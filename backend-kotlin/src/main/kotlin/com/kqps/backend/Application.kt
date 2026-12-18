package com.kqps.backend

import io.ktor.http.ContentType
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.engine.embeddedServer
import io.ktor.server.netty.Netty
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

fun main() {
    val config = AppConfig.fromEnvironment()
    // Deliberately do not open a database connection or run schema changes here.
    embeddedServer(Netty, host = "0.0.0.0", port = config.port) {
        module(config)
    }.start(wait = true)
}

fun Application.module(config: AppConfig) {
    install(ContentNegotiation) { json() }
    routing {
        get("/health") {
            val payload = buildJsonObject {
                put("status", "ok")
                put("service", "kqps-backend-kotlin")
                put("environment", config.environment)
                put("database", if (config.database == null) "disabled" else "configured-not-connected")
            }
            call.respondText(payload.toString(), ContentType.Application.Json)
        }
    }
}
