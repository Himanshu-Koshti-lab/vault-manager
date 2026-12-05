package com.example.vault.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;

import java.io.IOException;
import java.time.Duration;

/**
 * Serves the admin UI (the Vite build, copied to classpath:/static by the Dockerfile) from the backend,
 * so one process serves both UI and API on the same origin. Without a built UI these handlers find
 * nothing and the backend behaves as an API-only service (local development uses the Vite dev server).
 */
@Configuration
public class WebUiConfig implements WebMvcConfigurer {
    private static final String LOCATION = "classpath:/static/";

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        // Hashed build output never changes.
        registry.addResourceHandler("/assets/**")
                .addResourceLocations(LOCATION + "assets/")
                .setCacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());
        // Everything else, index.html included, is revalidated so a new release shows at once.
        registry.addResourceHandler("/**")
                .addResourceLocations(LOCATION)
                .setCacheControl(CacheControl.noCache())
                .resourceChain(true)
                .addResolver(new SpaFallbackResolver());
    }

    /**
     * Client-side routes (/apps/3, /audit, ...) have no file behind them: answer them with index.html and let
     * React Router take over. Paths that look like files (have an extension) and API paths still 404.
     */
    static class SpaFallbackResolver extends PathResourceResolver {
        @Override
        protected Resource getResource(String resourcePath, Resource location) throws IOException {
            if (resourcePath.startsWith("api/") || resourcePath.startsWith("actuator/")) {
                return null;
            }
            Resource requested = super.getResource(resourcePath, location);
            if (requested != null) {
                return requested;
            }
            String lastSegment = resourcePath.substring(resourcePath.lastIndexOf('/') + 1);
            return lastSegment.contains(".") ? null : super.getResource("index.html", location);
        }
    }
}
