//! Relais des interactions Discord : quand le bot de l'app sert aussi au calendrier, Discord envoie commandes et clics
//! au Worker (`release-calendar/`), qui les transmet ici par une connexion que l'app garde ouverte (`relay.js`).
//!
//! Actif seulement sur le PC relié (`calendar_key`). Sans bot unique, rien n'arrive par ici : la gateway suffit.
//! L'app accuse réception, puis répond elle-même à Discord, comme pour une interaction reçue par la gateway.

use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use tokio_websockets::{ClientBuilder, Message};
use twilight_model::application::interaction::Interaction;
use twilight_model::id::marker::ApplicationMarker;
use twilight_model::id::Id;

use crate::commands::calendar;

const PING_EVERY: Duration = Duration::from_secs(30);
/// Sans nouvelle depuis deux « ping » et demi, la connexion est considérée comme perdue (veille du PC, réseau coupé).
const SILENCE_MAX: Duration = Duration::from_secs(75);
const RETRY_MIN: Duration = Duration::from_secs(5);
const RETRY_MAX: Duration = Duration::from_secs(300);

#[derive(serde::Deserialize)]
struct Delivery {
    id: String,
    interaction: serde_json::Value,
}

/// Accusé à renvoyer et interaction à traiter. `None` : « pong », message illisible, ou interaction d'un autre bot
/// (le Worker sert encore l'ancien) ; sans accusé, le Worker répond à notre place.
fn parse_delivery(text: &str, app_id: Id<ApplicationMarker>) -> Option<(String, Interaction)> {
    let d: Delivery = serde_json::from_str(text).ok()?;
    let interaction: Interaction = serde_json::from_value(d.interaction)
        .map_err(|e| eprintln!("[Relais Discord] Interaction illisible : {e}"))
        .ok()?;
    if interaction.application_id != app_id {
        return None;
    }
    Some((serde_json::json!({ "ack": d.id }).to_string(), interaction))
}

/// Ouvre le relais jusqu'à `cancel`. PC non relié : le canal est fermé tout de suite et ne donne jamais rien.
pub fn open(app_id: Id<ApplicationMarker>, cancel: CancellationToken) -> mpsc::Receiver<Interaction> {
    let (tx, rx) = mpsc::channel(8);
    if let Some(key) = calendar::saved_key() {
        tokio::spawn(async move {
            tokio::select! {
                _ = cancel.cancelled() => {}
                _ = keep_connected(&key, app_id, &tx) => {}
            }
        });
    }
    rx
}

async fn keep_connected(key: &str, app_id: Id<ApplicationMarker>, tx: &mpsc::Sender<Interaction>) {
    let mut delay = RETRY_MIN;
    let mut reported = false;
    loop {
        let (connected, reason) = session(key, app_id, tx).await;
        if connected {
            delay = RETRY_MIN;
            reported = false;
        }
        // Une ligne par panne, pas une par essai.
        if !reported {
            eprintln!("[Relais Discord] {reason}, nouvel essai automatique.");
            reported = true;
        }
        tokio::time::sleep(delay).await;
        delay = (delay * 2).min(RETRY_MAX);
    }
}

/// Une connexion, jusqu'à sa fin. Rend `true` si elle a été établie, et la raison de l'arrêt.
async fn session(key: &str, app_id: Id<ApplicationMarker>, tx: &mpsc::Sender<Interaction>) -> (bool, String) {
    let mut ws = match connect(key).await {
        Ok(ws) => ws,
        Err(e) => return (false, format!("Connexion impossible ({e})")),
    };
    eprintln!("[Relais Discord] Connecté.");
    let mut heard = Instant::now();
    let mut ping = tokio::time::interval(PING_EVERY);
    loop {
        let outgoing = tokio::select! {
            _ = ping.tick() => {
                if heard.elapsed() > SILENCE_MAX {
                    return (true, "Connexion perdue".into());
                }
                "ping".to_string()
            }
            received = ws.next() => match received {
                Some(Ok(message)) => {
                    heard = Instant::now();
                    let Some((ack, interaction)) = message.as_text().and_then(|t| parse_delivery(t, app_id)) else { continue };
                    // Bot occupé ou arrêté : pas d'accusé, le Worker dit que l'app n'est pas joignable.
                    if tx.try_send(interaction).is_err() {
                        continue;
                    }
                    ack
                }
                Some(Err(e)) => return (true, format!("Connexion coupée ({e})")),
                None => return (true, "Connexion fermée".into()),
            },
        };
        if let Err(e) = ws.send(Message::text(outgoing)).await {
            return (true, format!("Connexion coupée ({e})"));
        }
    }
}

type Socket = tokio_websockets::WebSocketStream<tokio_websockets::MaybeTlsStream<tokio::net::TcpStream>>;

async fn connect(key: &str) -> Result<Socket, String> {
    let url = calendar::worker_url("/relay").replacen("http", "ws", 1);
    let auth = reqwest::header::HeaderValue::from_str(&format!("Bearer {key}")).map_err(|_| "clé illisible")?;
    let builder = ClientBuilder::new()
        .uri(&url).map_err(|e| e.to_string())?
        .add_header(reqwest::header::AUTHORIZATION, auth).map_err(|e| e.to_string())?;
    match tokio::time::timeout(Duration::from_secs(15), builder.connect()).await {
        Ok(Ok((ws, _))) => Ok(ws),
        Ok(Err(e)) => Err(e.to_string()),
        Err(_) => Err("délai dépassé".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Commande `/status` telle que Discord l'envoie à une adresse HTTP.
    fn delivery(app_id: &str) -> String {
        serde_json::json!({ "id": "abc", "interaction": {
            "id": "1", "application_id": app_id, "type": 2, "token": "jeton", "version": 1, "guild_id": "5",
            "channel": { "id": "7", "type": 0 }, "channel_id": "7", "locale": "fr", "entitlements": [],
            "authorizing_integration_owners": {}, "context": 0,
            "data": { "id": "9", "name": "status", "type": 1 },
            "member": { "user": { "id": "42", "username": "ana", "discriminator": "0", "avatar": null },
                "roles": [], "joined_at": "2024-01-01T00:00:00.000000+00:00", "deaf": false, "mute": false, "flags": 0, "permissions": "0" },
        } }).to_string()
    }

    #[test]
    fn reads_a_command_sent_over_http() {
        let (ack, i) = parse_delivery(&delivery("123"), Id::new(123)).expect("commande lue");
        assert_eq!(ack, r#"{"ack":"abc"}"#);
        assert_eq!(i.author_id().map(Id::get), Some(42));
        assert_eq!(i.channel.map(|c| c.id.get()), Some(7));
        assert_eq!(i.token, "jeton");
    }

    #[test]
    fn leaves_the_rest_unacknowledged() {
        assert!(parse_delivery(&delivery("999"), Id::new(123)).is_none(), "autre bot");
        for text in ["pong", "{}", r#"{"id":"a","interaction":{}}"#] {
            assert!(parse_delivery(text, Id::new(123)).is_none(), "{text}");
        }
    }
}
