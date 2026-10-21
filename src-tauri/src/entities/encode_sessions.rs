use sea_orm::entity::prelude::*;

#[derive(Clone, Debug, PartialEq, DeriveEntityModel)]
#[sea_orm(table_name = "encode_sessions")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub date: String,
    pub files: i32,
    pub ratio_pct: f64,
    pub saved_mb: f64,
    pub encode_secs: f64,
    /// "hevc" | "h264" | "mixed" ; "hevc" pour les sessions d'avant l'ajout de la colonne.
    pub video_codec: String,
    pub quality_metric: Option<String>,
    pub quality_score: Option<f32>,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {
    #[sea_orm(has_many = "super::encoded_files::Entity")]
    EncodedFiles,
}

impl Related<super::encoded_files::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::EncodedFiles.def()
    }
}

impl ActiveModelBehavior for ActiveModel {}