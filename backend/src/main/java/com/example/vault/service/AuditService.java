package com.example.vault.service;

import com.example.vault.domain.AuditEvent;
import com.example.vault.domain.Environment;
import com.example.vault.repository.AuditEventRepository;
import com.example.vault.web.dto.Dtos.AuditView;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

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
                .map(e -> new AuditView(e.getId(), e.getTimestamp(), e.getActor(), e.getActorType(), e.getAction(),
                        e.getApplicationName(), e.getEnvironment() == null ? null : e.getEnvironment().slug(), e.getDetails()))
                .toList();
    }
}
