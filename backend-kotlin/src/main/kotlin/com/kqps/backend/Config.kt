package com.kqps.backend

/** Configuration is read from the process environment; secret values are never logged. */
data class AppConfig(
    val environment: String,
    val port: Int,
    val database: DatabaseSettings?
) {
    companion object {
        fun fromEnvironment(env: Map<String, String> = System.getenv()): AppConfig {
            val environment = env["KQPS_ENV"]?.trim()?.lowercase().takeUnless { it.isNullOrEmpty() } ?: "production"
            require(environment in setOf("local", "test", "staging", "production")) {
                "KQPS_ENV must be local, test, staging, or production."
            }
            val port = env["PORT"]?.toIntOrNull() ?: 8080
            require(port in 1..65535) { "PORT must be between 1 and 65535." }

            val enabled = env["KQPS_ENABLE_DATABASE"]?.trim()?.lowercase() == "true"
            val database = if (!enabled) {
                null
            } else {
                require(environment == "local" || environment == "test") {
                    "Database connections are disabled outside local/test environments in this migration foundation."
                }
                val url = env["KQPS_DATABASE_URL"]?.trim().orEmpty()
                require(url.startsWith("jdbc:postgresql://")) {
                    "KQPS_DATABASE_URL must be a PostgreSQL JDBC URL."
                }
                DatabaseSettings(url)
            }
            return AppConfig(environment, port, database)
        }
    }
}

data class DatabaseSettings(val jdbcUrl: String)
