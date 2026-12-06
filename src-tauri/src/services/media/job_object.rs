//! Job Object Windows « tuer à la fermeture » pour les processus FFmpeg d'encodage.
//!
//! Le job est créé une fois et son handle n'est jamais fermé par l'app : Windows le ferme quand le
//! processus RenCodeX se termine, de quelque façon que ce soit (crash, fin de tâche), et tue alors
//! tous les processus rattachés. Sans lui, FFmpeg continuait seul après un crash.

use std::ffi::c_void;
use std::os::windows::io::RawHandle;
use std::sync::OnceLock;

use windows::core::PCWSTR;
use windows::Win32::Foundation::HANDLE;
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};

/// Handle du job, partagé entre threads (il n'est utilisé qu'en lecture une fois créé).
struct Job(HANDLE);
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

static JOB: OnceLock<Option<Job>> = OnceLock::new();

fn job() -> Option<HANDLE> {
    JOB.get_or_init(|| unsafe {
        let h = CreateJobObjectW(None, PCWSTR::null()).ok()?;
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(
            h,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const c_void,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        )
        .ok()?;
        Some(Job(h))
    })
    .as_ref()
    .map(|j| j.0)
}

/// Rattache le processus (handle de `tokio::process::Child`) au job. `false` si impossible :
/// l'encodage continue normalement, FFmpeg survivrait seulement à un crash de l'app.
pub fn attach(process: RawHandle) -> bool {
    let Some(job) = job() else { return false };
    unsafe { AssignProcessToJobObject(job, HANDLE(process)).is_ok() }
}
