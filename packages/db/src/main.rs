use std::env;

fn main() {
    let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
    let code = match rt.block_on(run()) {
        Ok(()) => 0,
        Err(message) => {
            eprintln!("{message}");
            1
        }
    };
    std::process::exit(code);
}

async fn run() -> Result<(), &'static str> {
    let _ = dotenvy::dotenv();
    let args: Vec<_> = env::args().skip(1).collect();
    if args.len() != 2 || args[0] != "migrate" || !matches!(args[1].as_str(), "deploy" | "status") {
        return Err("Usage: orderlah-db migrate deploy|status (DATABASE_URL required)");
    }
    let raw = env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is required")?;
    let url =
        orderlah_db::DatabaseUrl::parse(&raw).map_err(|_| "Invalid PostgreSQL DATABASE_URL")?;
    let pool = orderlah_db::connect(&url)
        .await
        .map_err(|_| "PostgreSQL connection failed; check DATABASE_URL, access and TLS")?;
    if args[1] == "deploy" {
        println!(
            "Applied {} pending migrations.",
            orderlah_db::migrate(&pool)
                .await
                .map_err(|_| "PostgreSQL migration failed; no pending changes committed")?
        );
    }
    let statuses = orderlah_db::status(&pool)
        .await
        .map_err(|_| "PostgreSQL migration history is incompatible")?;
    for s in &statuses {
        println!(
            "{} {}",
            s.label,
            if s.applied { "applied" } else { "pending" }
        );
    }
    if statuses.iter().any(|s| !s.applied) {
        return Err("Pending migrations remain");
    }
    Ok(())
}
