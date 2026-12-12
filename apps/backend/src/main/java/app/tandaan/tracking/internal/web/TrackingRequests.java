package app.tandaan.tracking.internal.web;

import java.net.URI;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import tools.jackson.databind.JsonNode;

final class TrackingRequests {
    private static final String STRONG_TAG = "\"[\\x21\\x23-\\x7E\\x80-\\xFF]*\"";
    private static final String ENTITY_TAG = "(?:W/)?" + STRONG_TAG;
    private static final Pattern CONCRETE_TAG = Pattern.compile(STRONG_TAG);
    private static final Pattern IF_MATCH_TAGS = Pattern.compile(ENTITY_TAG + "(?:[ \\t]*,[ \\t]*" + ENTITY_TAG + ")*");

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

    static String requireConcreteTag(HttpHeaders headers) {
        var values = headers.get(HttpHeaders.IF_MATCH);
        String value = values == null ? "" : String.join(",", values).trim();
        if (CONCRETE_TAG.matcher(value).matches()) {
            return value;
        }
        if (value.isEmpty() || value.equals("*") || IF_MATCH_TAGS.matcher(value).matches()) {
            throw new PreconditionRequired();
        }
        throw new MalformedRequest();
    }

    static ProblemDetail problem(HttpStatus status, String type, String detail) {
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(URI.create("/api/problems/" + type));
        return problem;
    }

    static final class PreconditionRequired extends RuntimeException {}

    static final class MalformedRequest extends RuntimeException {}
}
