package com.kqps.backend

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class LegacyPasswordHasherTest {
    // Synthetic vector generated with scrypt N=16384, r=8, p=1, dkLen=64.
    // It uses the same UTF-8 password and salt inputs as Node crypto.scryptSync.
    private val salt = "0123456789abcdef"
    private val hash = "aae6fdab35da4c0663acbbdd093711c9c5528c398e6fbff8b37025d7c11dc8b78fb968014e2c058087d9af8626e3f3d3019206de9f924b160c98163b70773a2a"

    @Test fun verifiesLegacyNodeScryptFormat() {
        assertTrue(LegacyPasswordHasher.verify("TestPass123!", salt, hash))
    }

    @Test fun rejectsWrongPassword() {
        assertFalse(LegacyPasswordHasher.verify("WrongPass123!", salt, hash))
    }

    @Test fun rejectsMalformedHashAndEmptySalt() {
        assertFalse(LegacyPasswordHasher.verify("TestPass123!", salt, "not-a-hash"))
        assertFalse(LegacyPasswordHasher.verify("TestPass123!", "", hash))
    }

    @Test fun rejectsPasswordsLongerThanCurrentLimit() {
        assertFalse(LegacyPasswordHasher.verify("x".repeat(129), salt, hash))
    }
}
