package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.BrowserSessionAccess;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Clock;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRequestHandler;
import org.springframework.security.web.csrf.XorCsrfTokenRequestAttributeHandler;
import org.springframework.security.web.header.writers.StaticHeadersWriter;
import tools.jackson.databind.json.JsonMapper;

@Configuration(proxyBeanMethods = false)
class AccountSecurity {
    @Bean
    Clock accountClock() {
        return Clock.systemUTC();
    }

    @Bean
    SecurityFilterChain apiSecurity(HttpSecurity http, BrowserSessionAccess sessions, JsonMapper json) {
        http.securityMatcher("/api/**")
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .requestCache(AbstractHttpConfigurer::disable)
            .logout(AbstractHttpConfigurer::disable)
            .headers(headers -> headers.cacheControl(cache -> cache.disable())
                .addHeaderWriter(new StaticHeadersWriter("Cache-Control", "no-store")))
            .addFilterBefore(new BrowserSessionFilter(sessions), CsrfFilter.class)
            .csrf(csrf -> csrf
                .csrfTokenRepository(new BrowserCsrfTokens(sessions))
                .csrfTokenRequestHandler(new HeaderCsrfHandler()))
            .exceptionHandling(errors -> errors
                .authenticationEntryPoint((request, response, exception) ->
                    problem(json, response, HttpStatus.UNAUTHORIZED, "authentication-required", "Sign in to continue."))
                .accessDeniedHandler((request, response, exception) ->
                    problem(json, response, HttpStatus.FORBIDDEN, "csrf-rejected", "Refresh the session before trying again.")))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.GET, "/api/session", "/api/csrf").permitAll()
                .requestMatchers(HttpMethod.POST, "/api/auth/sign-in", "/api/auth/verification/request",
                    "/api/auth/verification/complete", "/api/auth/password-reset/request",
                    "/api/auth/password-reset/complete").permitAll()
                .anyRequest().authenticated());
        return http.build();
    }

    private static final class HeaderCsrfHandler implements CsrfTokenRequestHandler {
        private final XorCsrfTokenRequestAttributeHandler masked = new XorCsrfTokenRequestAttributeHandler();

        @Override
        public void handle(HttpServletRequest request, HttpServletResponse response, Supplier<CsrfToken> token) {
            masked.handle(request, response, token);
        }

        @Override
        public String resolveCsrfTokenValue(HttpServletRequest request, CsrfToken token) {
            return request.getHeader(token.getHeaderName()) == null ? null : masked.resolveCsrfTokenValue(request, token);
        }
    }

    private static void problem(JsonMapper json, HttpServletResponse response, HttpStatus status,
                                String type, String detail) throws IOException {
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        json.writeValue(response.getOutputStream(), Map.of(
            "type", "/api/problems/" + type,
            "title", status.getReasonPhrase(),
            "status", status.value(),
            "detail", detail));
    }
}
