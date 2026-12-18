package com.example.vault;

import com.example.vault.repository.VaultApplicationRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Profile "dev": one-click admin sign-in, and no demo application. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Import(TestcontainersConfig.class)
class DevProfileTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired VaultApplicationRepository apps;

    @Test
    void devLoginSignsInAsTheAdminWithoutAPassword() throws Exception {
        mvc.perform(get("/api/auth/dev-login"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(true))
                .andExpect(jsonPath("$.username").value("admin"));
        String body = mvc.perform(post("/api/auth/dev-login"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.username").value("admin"))
                .andReturn().getResponse().getContentAsString();
        String token = mapper.readTree(body).get("token").asText();
        mvc.perform(get("/api/admin/applications").header("Authorization", "Bearer " + token)).andExpect(status().isOk());
    }

    @Test
    void noDemoApplicationIsSeeded() {
        assertThat(apps.existsByName("order-service")).isFalse();
    }
}
