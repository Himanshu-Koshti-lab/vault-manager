package com.example.vault.repository;

import com.example.vault.domain.AuditEvent;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface AuditEventRepository extends JpaRepository<AuditEvent, Long>, JpaSpecificationExecutor<AuditEvent> {
    List<AuditEvent> findAllByOrderByTimestampDesc(Pageable pageable);

    @Query("select distinct e.action from AuditEvent e order by e.action")
    List<String> findDistinctActions();
}
