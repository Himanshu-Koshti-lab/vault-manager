package com.example.vault.service;

import com.example.vault.domain.Environment;
import com.example.vault.domain.VaultApplication;
import com.example.vault.repository.ClientCredentialRepository;
import com.example.vault.repository.KubernetesAccessRepository;
import com.example.vault.repository.SecretRepository;
import com.example.vault.repository.VaultApplicationRepository;
import com.example.vault.web.ApiException;
import com.example.vault.web.dto.Dtos.ApplicationView;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
public class ApplicationService {
    private final VaultApplicationRepository apps;
    private final SecretRepository secrets;
    private final ClientCredentialRepository credentials;
    private final KubernetesAccessRepository kubernetesAccess;
    private final AuditService audit;

    public ApplicationService(VaultApplicationRepository apps, SecretRepository secrets,
                              ClientCredentialRepository credentials, KubernetesAccessRepository kubernetesAccess, AuditService audit) {
        this.apps = apps;
        this.secrets = secrets;
        this.credentials = credentials;
        this.kubernetesAccess = kubernetesAccess;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<ApplicationView> list() {
        Map<Long, Map<String, Long>> counts = new HashMap<>();
        for (Object[] row : secrets.countGrouped()) {
            counts.computeIfAbsent((Long) row[0], k -> new LinkedHashMap<>())
                    .put(((Environment) row[1]).slug(), (Long) row[2]);
        }
        return apps.findAllByOrderByNameAsc().stream().map(a -> toView(a, counts.get(a.getId()))).toList();
    }

    @Transactional(readOnly = true)
    public ApplicationView get(Long id) {
        VaultApplication app = find(id);
        Map<String, Long> c = new LinkedHashMap<>();
        for (Environment env : Environment.values()) c.put(env.slug(), secrets.countByApplicationAndEnvironment(app, env));
        return toView(app, c);
    }

    @Transactional
    public ApplicationView create(String name, String description, String actor) {
        if (apps.existsByName(name)) throw ApiException.conflict("Application '" + name + "' already exists");
        VaultApplication app = apps.save(new VaultApplication(name, description));
        audit.admin(actor, "APP_CREATED", name, null, null);
        return toView(app, null);
    }

    @Transactional
    public void delete(Long id, String actor) {
        VaultApplication app = find(id);
        secrets.deleteByApplication(app);
        credentials.deleteByApplication(app);
        kubernetesAccess.deleteByApplication(app);
        apps.delete(app);
        audit.admin(actor, "APP_DELETED", app.getName(), null, "all secrets, credentials and Kubernetes access rules removed");
    }

    public VaultApplication find(Long id) {
        return apps.findById(id).orElseThrow(() -> ApiException.notFound("Application " + id));
    }

    private ApplicationView toView(VaultApplication a, Map<String, Long> counts) {
        Map<String, Long> c = new LinkedHashMap<>();
        for (Environment env : Environment.values()) {
            c.put(env.slug(), counts == null ? 0L : counts.getOrDefault(env.slug(), 0L));
        }
        return new ApplicationView(a.getId(), a.getName(), a.getDescription(), a.getCreatedAt(), c);
    }
}
