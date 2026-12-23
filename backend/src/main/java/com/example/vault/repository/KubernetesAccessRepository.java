package com.example.vault.repository;

import com.example.vault.domain.Environment;
import com.example.vault.domain.KubernetesAccess;
import com.example.vault.domain.VaultApplication;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface KubernetesAccessRepository extends JpaRepository<KubernetesAccess, Long> {
    @EntityGraph(attributePaths = "application")
    Optional<KubernetesAccess> findByNamespaceAndServiceAccount(String namespace, String serviceAccount);
    List<KubernetesAccess> findByApplicationAndEnvironmentOrderByCreatedAtDesc(VaultApplication application, Environment environment);
    void deleteByApplication(VaultApplication application);
}
