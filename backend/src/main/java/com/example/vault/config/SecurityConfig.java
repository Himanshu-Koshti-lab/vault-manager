package com.example.vault.config;

import com.example.vault.security.ClientCredentialsAuthFilter;
import com.example.vault.security.JsonAuthEntryPoint;
import com.example.vault.security.KubernetesAuthFilter;
import com.example.vault.security.KubernetesTokenVerifier;
import com.example.vault.security.RequireHttpsFilter;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.core.Ordered;
import com.example.vault.service.CredentialService;
import com.example.vault.service.KubernetesAccessService;
import com.example.vault.web.dto.ApiError;
import tools.jackson.databind.ObjectMapper;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.List;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    /** BCrypt (cost 12) for the admin password and for application client secrets. */
    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(12);
    }

    // ------------------------------------------------------------------ consumer API: client id + secret, or a Kubernetes token
    @Bean
    @Order(1)
    SecurityFilterChain clientApiChain(HttpSecurity http, CredentialService credentials, KubernetesTokenVerifier kubernetes,
                                       KubernetesAccessService kubernetesAccess, ObjectMapper mapper) throws Exception {
        http.securityMatcher("/api/v1/**")
                .headers(h -> h.httpStrictTransportSecurity(hsts -> hsts.maxAgeInSeconds(31536000).includeSubDomains(true)))
                .csrf(c -> c.disable())
                .cors(c -> c.disable())
                .httpBasic(b -> b.disable())
                .formLogin(f -> f.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .addFilterBefore(new ClientCredentialsAuthFilter(credentials), UsernamePasswordAuthenticationFilter.class)
                .addFilterAfter(new KubernetesAuthFilter(kubernetes, kubernetesAccess, mapper), ClientCredentialsAuthFilter.class)
                .authorizeHttpRequests(a -> a.anyRequest().hasRole("CLIENT"))
                .exceptionHandling(e -> e.authenticationEntryPoint(
                        new JsonAuthEntryPoint(mapper, "Valid client credentials required (X-Vault-Client-Id / X-Vault-Client-Secret or HTTP Basic), or a Kubernetes ServiceAccount token issued for this vault")));
        return http.build();
    }

    // ------------------------------------------------------------------ admin API: JWT bearer
    @Bean
    @Order(2)
    SecurityFilterChain adminApiChain(HttpSecurity http, ObjectMapper mapper) throws Exception {
        JwtGrantedAuthoritiesConverter roles = new JwtGrantedAuthoritiesConverter();
        roles.setAuthoritiesClaimName("roles");
        roles.setAuthorityPrefix("ROLE_");
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(roles);

        JsonAuthEntryPoint entryPoint = new JsonAuthEntryPoint(mapper, "Admin login required");
        http.securityMatcher("/api/**", "/actuator/**")
                .headers(h -> h.httpStrictTransportSecurity(hsts -> hsts.maxAgeInSeconds(31536000).includeSubDomains(true)))
                .csrf(c -> c.disable())
                .cors(Customizer.withDefaults())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers("/api/auth/login", "/api/auth/transport-key", "/api/auth/dev-login").permitAll()
                        .requestMatchers(RequireHttpsFilter.PLAIN_HTTP_PATHS.toArray(String[]::new)).permitAll()
                        .requestMatchers("/api/auth/**", "/api/admin/**").hasRole("ADMIN")
                        .anyRequest().denyAll())
                .oauth2ResourceServer(o -> o.jwt(j -> j.jwtAuthenticationConverter(converter))
                        .authenticationEntryPoint(entryPoint))
                .exceptionHandling(e -> e.authenticationEntryPoint(entryPoint)
                        .accessDeniedHandler((req, res, ex) -> {
                            res.setStatus(HttpStatus.FORBIDDEN.value());
                            res.setContentType(MediaType.APPLICATION_JSON_VALUE);
                            mapper.writeValue(res.getOutputStream(), ApiError.of(HttpStatus.FORBIDDEN, "Access denied"));
                        }));
        return http.build();
    }

    // ------------------------------------------------------------------ admin UI: static files, public
    /**
     * The built admin UI (see WebUiConfig). The files hold no data, so they are public; everything they show
     * comes from the admin API, which requires a login. This chain only adds browser security headers.
     */
    @Bean
    @Order(3)
    SecurityFilterChain uiChain(HttpSecurity http) throws Exception {
        http.securityMatcher("/**")
                .headers(h -> h
                        .httpStrictTransportSecurity(hsts -> hsts.maxAgeInSeconds(31536000).includeSubDomains(true))
                        .frameOptions(f -> f.deny())
                        // WebUiConfig sets Cache-Control per file type.
                        .cacheControl(c -> c.disable())
                        .referrerPolicy(r -> r.policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER))
                        .contentSecurityPolicy(csp -> csp.policyDirectives(
                                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                                        + "img-src 'self' data:; font-src 'self' data:; connect-src 'self'; "
                                        + "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'")))
                .csrf(c -> c.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a.anyRequest().permitAll());
        return http.build();
    }

    /** Runs before everything else (including Spring Security) when vault.security.require-https=true. */
    @Bean
    FilterRegistrationBean<RequireHttpsFilter> requireHttpsFilter(VaultProperties props, ObjectMapper mapper) {
        FilterRegistrationBean<RequireHttpsFilter> reg = new FilterRegistrationBean<>(new RequireHttpsFilter(mapper));
        reg.setOrder(Ordered.HIGHEST_PRECEDENCE);
        reg.setEnabled(props.security() != null && props.security().requireHttps());
        return reg;
    }

    @Bean
    SecretKey jwtKey(VaultProperties props) {
        byte[] bytes = props.jwtSecret().getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) throw new IllegalStateException("vault.jwt-secret must be at least 32 bytes");
        return new SecretKeySpec(bytes, "HmacSHA256");
    }

    @Bean
    JwtEncoder jwtEncoder(SecretKey jwtKey) {
        return new NimbusJwtEncoder(new ImmutableSecret<>(jwtKey));
    }

    @Bean
    JwtDecoder jwtDecoder(SecretKey jwtKey) {
        return NimbusJwtDecoder.withSecretKey(jwtKey).macAlgorithm(MacAlgorithm.HS256).build();
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource(VaultProperties props) {
        CorsConfiguration cfg = new CorsConfiguration();
        cfg.setAllowedOrigins(props.corsAllowedOrigins());
        cfg.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        cfg.setAllowedHeaders(List.of("Authorization", "Content-Type"));
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", cfg);
        return source;
    }
}
