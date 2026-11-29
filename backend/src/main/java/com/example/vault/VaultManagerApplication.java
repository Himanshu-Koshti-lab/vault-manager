package com.example.vault;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class VaultManagerApplication {
    public static void main(String[] args) {
        SpringApplication.run(VaultManagerApplication.class, args);
    }
}
