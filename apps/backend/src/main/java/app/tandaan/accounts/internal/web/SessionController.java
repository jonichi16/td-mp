package app.tandaan.accounts.internal.web;

import com.fasterxml.jackson.annotation.JsonProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class SessionController {
    @GetMapping(path = "/api/session", produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<SessionView> session() {
        return ResponseEntity.ok()
            .cacheControl(CacheControl.noStore())
            .body(new SessionView(SessionState.SIGNED_OUT));
    }

    record SessionView(SessionState state) {}

    enum SessionState {
        @JsonProperty("signedOut")
        SIGNED_OUT
    }
}
