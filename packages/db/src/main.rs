use std::env;

fn main() {
    if let Err(message) = run() {
        eprintln!("{message}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), &'static str> {
    let _ = dotenvy::dotenv();
    let args: Vec<_> = env::args().skip(1).collect();
    if (args.len() != 2 || args[0] != "migrate" || !matches!(args[1].as_str(), "deploy" | "status"))
        && args.as_slice() != ["seed"]
    {
        return Err(
            "Usage: orderlah-db migrate deploy|status | orderlah-db seed (DATABASE_URL required)",
        );
    }
    let raw = env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is required")?;
    let url =
        orderlah_db::DatabaseUrl::parse(&raw).map_err(|_| "Invalid PostgreSQL DATABASE_URL")?;
    let mut c = orderlah_db::connect(&url)
        .map_err(|_| "PostgreSQL connection failed; check DATABASE_URL, access and TLS")?;
    if args[0] == "seed" {
        orderlah_db::migrate(&mut c)
            .map_err(|_| "PostgreSQL migration failed; no pending changes committed")?;
        if orderlah_db::seed_demo(&mut c).map_err(|_| "Demo seed failed")? {
            println!("Loaded the demo cafes.");
        } else {
            println!("Shops already exist; demo data skipped.");
        }
        return Ok(());
    }
    if args[1] == "deploy" {
        println!(
            "Applied {} pending migrations.",
            orderlah_db::migrate(&mut c)
                .map_err(|_| "PostgreSQL migration failed; no pending changes committed")?
        );
    }
    let statuses =
        orderlah_db::status(&mut c).map_err(|_| "PostgreSQL migration history is incompatible")?;
    for s in &statuses {
        println!(
            "{} {}",
            s.version,
            if s.applied { "applied" } else { "pending" }
        );
    }
    if statuses.iter().any(|s| !s.applied) {
        return Err("Pending migrations remain");
    }
    Ok(())
}
