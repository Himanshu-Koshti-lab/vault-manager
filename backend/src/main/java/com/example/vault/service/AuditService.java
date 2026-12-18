package com.example.vault.service;

import com.example.vault.domain.AuditEvent;
import com.example.vault.domain.Environment;
import com.example.vault.repository.AuditEventRepository;
import com.example.vault.web.dto.Dtos.AuditPage;
import com.example.vault.web.dto.Dtos.AuditView;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Service
public class AuditService {
    private final AuditEventRepository repo;

    public AuditService(AuditEventRepository repo) {
        this.repo = repo;
    }

    @Transactional
    public void admin(String actor, String action, String app, Environment env, String details) {
        repo.save(new AuditEvent(actor, "ADMIN", action, app, env, details));
    }

    /**
     * Client reads run inside read-only transactions (which PostgreSQL enforces), so the audit
     * entry is written in its own transaction.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void client(String clientId, String action, String app, Environment env, String details) {
        repo.save(new AuditEvent(clientId, "CLIENT", action, app, env, details));
    }

    @Transactional(readOnly = true)
    public List<AuditView> recent(int limit) {
        return repo.findAllByOrderByTimestampDesc(PageRequest.of(0, Math.min(Math.max(limit, 1), 500))).stream()
                .map(AuditService::view)
                .toList();
    }

    public static final int MAX_PAGE_SIZE = 100;

    /** One page of events, newest first. */
    public AuditPage page(int page, int size, String q, String actorType, Environment env, String action) {
        return page(page, size, q, actorType, env, action, false);
    }

    /**
     * One page of events, newest first, or oldest first when {@code oldestFirst}. All filters are optional:
     * {@code q} matches actor, action, application or details (case-insensitive); the others must match exactly.
     */
    @Transactional(readOnly = true)
    public AuditPage page(int page, int size, String q, String actorType, Environment env, String action, boolean oldestFirst) {
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
        int safePage = Math.max(page, 0);
        Sort.Direction dir = oldestFirst ? Sort.Direction.ASC : Sort.Direction.DESC;
        Page<AuditEvent> result = repo.findAll(filter(q, actorType, env, action),
                PageRequest.of(safePage, safeSize, Sort.by(new Sort.Order(dir, "timestamp"), new Sort.Order(dir, "id"))));
        return new AuditPage(result.map(AuditService::view).getContent(), safePage, safeSize,
                result.getTotalElements(), result.getTotalPages(), repo.findDistinctActions());
    }

    private static Specification<AuditEvent> filter(String q, String actorType, Environment env, String action) {
        return (root, query, cb) -> {
            var where = new ArrayList<jakarta.persistence.criteria.Predicate>();
            if (q != null && !q.isBlank()) {
                String like = "%" + q.trim().toLowerCase(Locale.ROOT)
                        .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
                where.add(cb.or(
                        cb.like(cb.lower(root.get("actor")), like, '\\'),
                        cb.like(cb.lower(root.get("action")), like, '\\'),
                        cb.like(cb.lower(root.get("applicationName")), like, '\\'),
                        cb.like(cb.lower(root.get("details")), like, '\\')));
            }
            if (actorType != null && !actorType.isBlank()) {
                where.add(cb.equal(root.get("actorType"), actorType.trim().toUpperCase(Locale.ROOT)));
            }
            if (env != null) where.add(cb.equal(root.get("environment"), env));
            if (action != null && !action.isBlank()) where.add(cb.equal(root.get("action"), action.trim()));
            return cb.and(where.toArray(jakarta.persistence.criteria.Predicate[]::new));
        };
    }

    private static AuditView view(AuditEvent e) {
        return new AuditView(e.getId(), e.getTimestamp(), e.getActor(), e.getActorType(), e.getAction(),
                e.getApplicationName(), e.getEnvironment() == null ? null : e.getEnvironment().slug(), e.getDetails());
    }
}
