package com.example.vault;

import com.example.vault.security.RequireHttpsFilter;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.assertj.core.api.Assertions.assertThat;

class RequireHttpsFilterTest {
    private final RequireHttpsFilter filter = new RequireHttpsFilter(new ObjectMapper().registerModule(new JavaTimeModule()));

    private MockHttpServletResponse run(String uri, boolean secure) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", uri);
        req.setSecure(secure);
        MockHttpServletResponse res = new MockHttpServletResponse();
        filter.doFilter(req, res, new MockFilterChain());
        return res;
    }

    @Test
    void plainHttpIsRefused() throws Exception {
        MockHttpServletResponse res = run("/api/v1/secrets", false);
        assertThat(res.getStatus()).isEqualTo(403);
        assertThat(res.getContentAsString()).contains("HTTPS_REQUIRED");
    }

    @Test
    void httpsIsAllowed() throws Exception {
        assertThat(run("/api/v1/secrets", true).getStatus()).isEqualTo(200);
    }

    @Test
    void healthCheckStaysReachableOverHttpForLoadBalancers() throws Exception {
        assertThat(run("/actuator/health", false).getStatus()).isEqualTo(200);
    }

    @Test
    void kubernetesProbesStayReachableOverHttp() throws Exception {
        assertThat(run("/actuator/health/liveness", false).getStatus()).isEqualTo(200);
        assertThat(run("/actuator/health/readiness", false).getStatus()).isEqualTo(200);
    }

    @Test
    void prometheusMetricsAreReachableOverHttp() throws Exception {
        assertThat(run("/actuator/prometheus", false).getStatus()).isEqualTo(200);
    }

    @Test
    void otherActuatorPathsStillNeedHttps() throws Exception {
        assertThat(run("/actuator/health/db", false).getStatus()).isEqualTo(403);
    }
}
