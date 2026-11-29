package com.example.vault.repository;

import com.example.vault.domain.VaultApplication;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface VaultApplicationRepository extends JpaRepository<VaultApplication, Long> {
    Optional<VaultApplication> findByName(String name);
    boolean existsByName(String name);
    List<VaultApplication> findAllByOrderByNameAsc();
}
