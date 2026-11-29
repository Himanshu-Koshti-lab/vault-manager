package com.example.vault.web.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.springframework.http.HttpStatus;

import java.time.Instant;

/** Error body. {@code code} is a stable machine-readable reason, present only where clients act on it. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ApiError(int status, String error, String code, String message, Instant timestamp) {
    public static ApiError of(HttpStatus status, String message) {
        return of(status, null, message);
    }

    public static ApiError of(HttpStatus status, String code, String message) {
        return new ApiError(status.value(), status.getReasonPhrase(), code, message, Instant.now());
    }
}
