package com.example.vault.repository;

import com.example.vault.domain.ClientCredential;
import com.example.vault.domain.Environment;
import com.example.vault.domain.VaultApplication;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ClientCredentialRepository extends JpaRepository<ClientCredential, Long> {
    @EntityGraph(attributePaths = "application")
    Optional<ClientCredential> findByClientId(String clientId);
    List<ClientCredential> findByApplicationAndEnvironmentOrderByCreatedAtDesc(VaultApplication application, Environment environment);
    void deleteByApplication(VaultApplication application);
}
