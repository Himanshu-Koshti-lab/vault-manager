package com.example.vault.repository;

import com.example.vault.domain.Environment;
import com.example.vault.domain.Secret;
import com.example.vault.domain.VaultApplication;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface SecretRepository extends JpaRepository<Secret, Long> {
    List<Secret> findByApplicationAndEnvironmentOrderByKeyAsc(VaultApplication application, Environment environment);
    List<Secret> findByApplicationAndEnvironmentAndKeyIn(VaultApplication application, Environment environment, Collection<String> keys);
    Optional<Secret> findByApplicationAndEnvironmentAndKey(VaultApplication application, Environment environment, String key);
    long countByApplicationAndEnvironment(VaultApplication application, Environment environment);
    void deleteByApplication(VaultApplication application);

    @Query("select s.application.id, s.environment, count(s) from Secret s group by s.application.id, s.environment")
    List<Object[]> countGrouped();
}
