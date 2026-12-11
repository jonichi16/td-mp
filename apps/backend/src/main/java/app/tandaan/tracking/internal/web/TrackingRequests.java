package app.tandaan.tracking.internal.web;

import java.net.URI;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import tools.jackson.databind.JsonNode;

final class TrackingRequests {
    private TrackingRequests() {}

    static UUID parseUuid(String value) {
        UUID id;
        try {
            id = UUID.fromString(value);
        } catch (IllegalArgumentException invalid) {
            throw new MalformedRequest();
        }
        if (!id.toString().equalsIgnoreCase(value)) {
            throw new MalformedRequest();
        }
        return id;
    }

    static String requiredText(JsonNode value) {
        if (!value.isString()) {
            throw new MalformedRequest();
        }
        return value.asString();
    }

    static ProblemDetail problem(HttpStatus status, String type, String detail) {
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(URI.create("/api/problems/" + type));
        return problem;
    }

    static final class MalformedRequest extends RuntimeException {}
}
