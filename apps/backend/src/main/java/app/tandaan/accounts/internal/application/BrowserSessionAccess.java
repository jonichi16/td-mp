package app.tandaan.accounts.internal.application;

import app.tandaan.accounts.internal.persistence.BrowserSessions;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BrowserSessionAccess {
    private final BrowserSessions sessions;

    BrowserSessionAccess(BrowserSessions sessions) {
        this.sessions = sessions;
    }

    @Transactional
    public ActiveBrowserSession resolve(String cookie) {
        return sessions.touch(cookie);
    }

    @Transactional
    public String provisionAnonymous(String csrfSecret) {
        return sessions.create(null, csrfSecret);
    }

    @Transactional
    public void revoke(ActiveBrowserSession currentSession) {
        sessions.delete(currentSession);
    }
}
