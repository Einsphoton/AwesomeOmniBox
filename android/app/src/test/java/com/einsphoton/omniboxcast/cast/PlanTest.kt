package com.einsphoton.omniboxcast.cast

import org.junit.Assert.assertEquals
import org.junit.Test

class PlanTest {

    private fun probe(directOk: Boolean, reason: String = "ok") = ProbeResult(
        url = "http://src/movie.mp4",
        finalUrl = "http://src/movie.mp4",
        status = if (directOk) 200 else 403,
        contentType = "video/mp4",
        hls = false,
        directOk = directOk,
        needHeaders = !directOk,
        reason = reason,
    )

    @Test
    fun directWhenProbeSaysSourceIsReachable() {
        val plan = CastPlan.plan(probe = probe(true), preferDirect = true)
        assertEquals(CastMode.SOURCE, plan.mode)
    }

    @Test
    fun relayWhenProbeFails() {
        val plan = CastPlan.plan(probe = probe(false, "源站要求 Referer"), preferDirect = true)
        assertEquals(CastMode.RELAY, plan.mode)
        assertEquals("源站要求 Referer", plan.reason)
    }

    @Test
    fun relayWhenRemuxUnavailable() {
        val plan = CastPlan.plan(
            probe = probe(false),
            preferDirect = true,
            hls = true,
            allowRemux = true,
            remuxAvailable = false,
        )
        assertEquals(CastMode.RELAY, plan.mode)
    }

    @Test
    fun remuxOnlyWhenFfmpegIsAvailable() {
        val plan = CastPlan.plan(
            probe = probe(false),
            preferDirect = true,
            hls = true,
            allowRemux = true,
            remuxAvailable = true,
        )
        assertEquals(CastMode.REMUX, plan.mode)
    }

    @Test
    fun deviceWithoutHlsSupportFallsBackToRelay() {
        val plan = CastPlan.plan(
            probe = probe(true).copy(hls = true),
            preferDirect = true,
            hls = true,
            allowRemux = false,
            remuxAvailable = false,
            deviceSupportsHls = false,
        )
        assertEquals(CastMode.RELAY, plan.mode)
    }

    @Test
    fun explicitModesWin() {
        assertEquals(CastMode.SOURCE, CastPlan.plan(requested = "source").mode)
        assertEquals(CastMode.RELAY, CastPlan.plan(requested = "relay").mode)
        assertEquals(CastMode.REMUX, CastPlan.plan(requested = "remux").mode)
    }

    @Test
    fun noDirectWhenUserDisabledIt() {
        val plan = CastPlan.plan(probe = probe(true), preferDirect = false)
        assertEquals(CastMode.RELAY, plan.mode)
    }
}
