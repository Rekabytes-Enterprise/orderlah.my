use std::{env, net::SocketAddr, path::PathBuf};

pub struct Shop {
    pub username: String,
    pub password: String,
    pub token_secret: String,
}

pub struct Config {
    pub bind: SocketAddr,
    pub database_url: orderlah_db::DatabaseUrl,
    pub upload_dir: PathBuf,
    pub timezone: String,
    /// None turns the shop API off.
    pub shop: Option<Shop>,
}

fn var(name: &str) -> String {
    env::var(name).unwrap_or_default().trim().to_owned()
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let production = match var("ENV").as_str() {
            "" | "development" => false,
            "production" => true,
            _ => return Err("ENV must be development or production".into()),
        };
        let bind = match var("BIND_ADDR").as_str() {
            "" => "127.0.0.1:4930".to_owned(),
            v => v.to_owned(),
        }
        .parse()
        .map_err(|_| "BIND_ADDR must be host:port")?;
        let raw = var("DATABASE_URL");
        if raw.is_empty() {
            return Err("DATABASE_URL is required".into());
        }
        let database_url = orderlah_db::DatabaseUrl::parse(&raw).map_err(|e| e.to_string())?;
        let upload_dir = PathBuf::from(match var("UPLOAD_DIR").as_str() {
            "" => "uploads".to_owned(),
            v => v.to_owned(),
        });
        let timezone = match var("SHOP_TIMEZONE").as_str() {
            "" => "Asia/Kuala_Lumpur".to_owned(),
            v => v.to_owned(),
        };
        let (username, password, token_secret) = (
            var("SHOP_USERNAME"),
            var("SHOP_PASSWORD"),
            var("SHOP_TOKEN_SECRET"),
        );
        let shop = if username.is_empty() || password.is_empty() || token_secret.is_empty() {
            None
        } else {
            if production && (password.len() < 8 || token_secret.len() < 32) {
                return Err(
                    "Production needs SHOP_PASSWORD of 8+ and SHOP_TOKEN_SECRET of 32+ characters"
                        .into(),
                );
            }
            Some(Shop {
                username,
                password,
                token_secret,
            })
        };
        Ok(Self {
            bind,
            database_url,
            upload_dir,
            timezone,
            shop,
        })
    }
}
