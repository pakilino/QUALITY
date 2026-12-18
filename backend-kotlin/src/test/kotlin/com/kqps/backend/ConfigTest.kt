package com.kqps.backend

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertFailsWith

class ConfigTest {
    @Test fun databaseIsDisabledByDefault() {
        val config = AppConfig.fromEnvironment(emptyMap())
        assertNull(config.database)
        assertEquals(8080, config.port)
    }

    @Test fun databaseCanOnlyBeConfiguredForLocalOrTest() {
        val error = assertFailsWith<IllegalArgumentException> {
            AppConfig.fromEnvironment(mapOf(
                "KQPS_ENV" to "production",
                "KQPS_ENABLE_DATABASE" to "true",
                "KQPS_DATABASE_URL" to "jdbc:postgresql://localhost/test"
            ))
        }
        assertEquals(true, error.message!!.contains("disabled outside local/test"))
    }

    @Test fun enabledDatabaseRequiresPostgresJdbcUrl() {
        assertFailsWith<IllegalArgumentException> {
            AppConfig.fromEnvironment(mapOf(
                "KQPS_ENV" to "test",
                "KQPS_ENABLE_DATABASE" to "true",
                "KQPS_DATABASE_URL" to "https://example.invalid"
            ))
        }
    }

    @Test fun portMustBeValid() {
        assertFailsWith<IllegalArgumentException> {
            AppConfig.fromEnvironment(mapOf("PORT" to "70000"))
        }
    }
}
