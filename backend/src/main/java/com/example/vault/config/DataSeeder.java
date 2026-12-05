package com.example.vault.config;

import com.example.vault.domain.AdminUser;
import com.example.vault.domain.Environment;
import com.example.vault.domain.VaultApplication;
import com.example.vault.repository.AdminUserRepository;
import com.example.vault.repository.VaultApplicationRepository;
import com.example.vault.service.CredentialService;
import com.example.vault.service.SecretService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Creates the initial admin user and (optionally) a demo application with DUMMY secrets.
 * Runs only when the corresponding rows do not yet exist.
 *
 * Several instances may start at once (e.g. two Kubernetes replicas on a fresh database). A transaction-scoped
 * advisory lock makes them seed one after the other: the second waits for the first to commit, then finds
 * the rows and skips them, instead of failing on the unique username and stopping.
 */
@Component
public class DataSeeder implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(DataSeeder.class);
    private static final String SYSTEM = "system";

    private final VaultProperties props;
    private final AdminUserRepository admins;
    private final VaultApplicationRepository apps;
    private final SecretService secrets;
    private final CredentialService credentials;
    private final PasswordEncoder encoder;
    private final JdbcTemplate jdbc;

    public DataSeeder(VaultProperties props, AdminUserRepository admins, VaultApplicationRepository apps,
                      SecretService secrets, CredentialService credentials, PasswordEncoder encoder,
                      JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.props = props;
        this.admins = admins;
        this.apps = apps;
        this.secrets = secrets;
        this.credentials = credentials;
        this.encoder = encoder;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        // Held until this transaction ends; JdbcTemplate uses the same connection as the JPA transaction.
        jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtext('vault-manager:data-seeder'))");
        if (admins.findByUsername(props.admin().username()).isEmpty()) {
            admins.save(new AdminUser(props.admin().username(), encoder.encode(props.admin().password())));
            log.info("Created admin user '{}' (password from vault.admin.password - change it!)", props.admin().username());
        }
        if (props.seedDemoData() && !apps.existsByName("order-service")) {
            seedDemo();
        }
    }

    private void seedDemo() {
        VaultApplication app = apps.save(new VaultApplication("order-service", "Demo application seeded with dummy secrets"));
        for (Environment env : Environment.values()) {
            String e = env.slug();
            Map<String, String> values = new LinkedHashMap<>();
            values.put("DB_URL", "jdbc:postgresql://" + e + "-db.example.internal:5432/orders");
            values.put("DB_USERNAME", "orders_" + e);
            values.put("DB_PASSWORD", "dummy-" + e + "-db-password");
            values.put("PAYMENT_API_KEY", "pk_" + e + "_dummy_1234567890");
            values.put("JWT_SIGNING_KEY", "dummy-" + e + "-jwt-signing-key");
            values.forEach((k, v) -> secrets.create(app, env, k, v, SYSTEM));
            // Well-known DUMMY credentials so the README examples work out of the box.
            credentials.store(app, env, "order-service-" + e, "dummy-" + e + "-client-secret", "demo credential", SYSTEM);
        }
        log.info("Seeded demo application 'order-service' (dev/qa/prod) with dummy secrets and credentials");
    }
}
