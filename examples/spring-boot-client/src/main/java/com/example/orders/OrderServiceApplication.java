package com.example.orders;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
public class OrderServiceApplication {
    public static void main(String[] args) {
        SpringApplication.run(OrderServiceApplication.class, args);
    }

    @Bean
    CommandLineRunner show(@Value("${app.db.url}") String dbUrl,
                           @Value("${app.db.username}") String dbUser,
                           @Value("${app.db.password}") String dbPassword) {
        return args -> {
            System.out.println("DB url      = " + dbUrl);
            System.out.println("DB username = " + dbUser);
            // Never print real secrets; this demo only shows that the value was resolved.
            System.out.println("DB password = " + "*".repeat(dbPassword.length()) + " (" + dbPassword.length() + " chars, loaded from vault)");
        };
    }
}
