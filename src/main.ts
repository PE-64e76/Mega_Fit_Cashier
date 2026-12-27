import { bootstrap } from "./app.bootstrap";

// config.service has loaded the .env file by now. Without these the server would start and then fail on the first login.
const missing = ["DB_URI", "REDIS_URI", "USER_ACCESS_TOKEN_SECRET_KEY", "USER_REFRESH_TOKEN_SECRET_KEY"].filter((key) => !process.env[key]?.trim());
if (missing.length) {
    console.error(`The server cannot start. Missing settings: ${missing.join(", ")}. See .env.example.`);
    process.exit(1);
}
void bootstrap();
