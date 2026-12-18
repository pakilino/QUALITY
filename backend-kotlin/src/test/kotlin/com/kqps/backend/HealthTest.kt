package com.kqps.backend

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.testing.testApplication
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

class HealthTest {
    @Test fun healthEndpointDoesNotRequireDatabase() = testApplication {
        application { module(AppConfig.fromEnvironment(emptyMap())) }
        val response = client.get("/health")
        assertEquals(200, response.status.value)
        val body = response.bodyAsText()
        assertContains(body, "\"status\":\"ok\"")
        assertContains(body, "\"database\":\"disabled\"")
    }
}
