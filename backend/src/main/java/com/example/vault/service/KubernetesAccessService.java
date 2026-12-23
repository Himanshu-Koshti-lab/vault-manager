package com.example.vault.service;

import com.example.vault.domain.Environment;
import com.example.vault.domain.KubernetesAccess;
import com.example.vault.domain.VaultApplication;
import com.example.vault.repository.KubernetesAccessRepository;
import com.example.vault.security.ClientPrincipal;
import com.example.vault.security.ServiceAccountIdentity;
import com.example.vault.web.ApiException;
import com.example.vault.web.dto.Dtos.KubernetesAccessView;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

/** The access rules of Kubernetes sign-in: ServiceAccount → one application and environment. */
@Service
public class KubernetesAccessService {
    private static final int MAX_ACTOR = 128;   // audit_events.actor

    private final KubernetesAccessRepository repo;
    private final AuditService audit;

    public KubernetesAccessService(KubernetesAccessRepository repo, AuditService audit) {
        this.repo = repo;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<KubernetesAccessView> list(VaultApplication app, Environment env) {
        return repo.findByApplicationAndEnvironmentOrderByCreatedAtDesc(app, env).stream()
                .map(KubernetesAccessService::view).toList();
    }

    @Transactional
    public KubernetesAccessView create(VaultApplication app, Environment env, String namespace, String serviceAccount, String actor) {
        // Every pod that names no ServiceAccount runs as "default": a rule for it would let all of them in.
        if (serviceAccount.equals("default")) {
            throw ApiException.badRequest("serviceAccount: give the service its own ServiceAccount; every pod without one runs as 'default'");
        }
        repo.findByNamespaceAndServiceAccount(namespace, serviceAccount).ifPresent(r -> {
            throw ApiException.conflict(r.identity() + " already reads " + r.getApplication().getName() + " (" + r.getEnvironment().slug()
                    + "). A ServiceAccount reads one application and environment");
        });
        KubernetesAccess rule = repo.save(new KubernetesAccess(app, env, namespace, serviceAccount, actor));
        audit.admin(actor, "K8S_ACCESS_CREATED", app.getName(), env, "serviceAccount=" + rule.identity());
        return view(rule);
    }

    @Transactional
    public void setEnabled(VaultApplication app, Long id, boolean enabled, String actor) {
        KubernetesAccess rule = owned(app, id);
        rule.setEnabled(enabled);
        audit.admin(actor, enabled ? "K8S_ACCESS_ENABLED" : "K8S_ACCESS_DISABLED", app.getName(), rule.getEnvironment(),
                "serviceAccount=" + rule.identity());
    }

    @Transactional
    public void delete(VaultApplication app, Long id, String actor) {
        KubernetesAccess rule = owned(app, id);
        repo.delete(rule);
        audit.admin(actor, "K8S_ACCESS_DELETED", app.getName(), rule.getEnvironment(), "serviceAccount=" + rule.identity());
    }

    /** The scope of a ServiceAccount that Kubernetes has already confirmed. Empty (and audited) without an enabled rule. */
    @Transactional
    public Optional<ClientPrincipal> authorize(ServiceAccountIdentity who) {
        Optional<KubernetesAccess> found = repo.findByNamespaceAndServiceAccount(who.namespace(), who.name());
        if (found.isEmpty() || !found.get().isEnabled()) {
            String actor = who.toString();
            audit.client(actor.length() > MAX_ACTOR ? actor.substring(0, MAX_ACTOR) : actor, "K8S_AUTH_FAILED",
                    found.map(r -> r.getApplication().getName()).orElse(null),
                    found.map(KubernetesAccess::getEnvironment).orElse(null),
                    found.isEmpty() ? "no access rule" : "access rule disabled");
            return Optional.empty();
        }
        KubernetesAccess rule = found.get();
        rule.setLastUsedAt(Instant.now());
        return Optional.of(new ClientPrincipal(rule.identity(), rule.getApplication().getId(),
                rule.getApplication().getName(), rule.getEnvironment()));
    }

    private KubernetesAccess owned(VaultApplication app, Long id) {
        return repo.findById(id).filter(r -> r.getApplication().getId().equals(app.getId()))
                .orElseThrow(() -> ApiException.notFound("Kubernetes access rule"));
    }

    private static KubernetesAccessView view(KubernetesAccess r) {
        return new KubernetesAccessView(r.getId(), r.getNamespace(), r.getServiceAccount(), r.isEnabled(),
                r.getCreatedAt(), r.getCreatedBy(), r.getLastUsedAt());
    }
}
