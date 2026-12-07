package app.tandaan;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ModuleBoundariesTest {
    @Test
    void verifiesModuleBoundaries() {
        var modules = ApplicationModules.of(TandaanApplication.class);
        assertThat(modules.getModuleByName("accounts")).isPresent();
        assertThat(modules.getModuleByName("tracking")).isPresent();
        modules.verify();
    }
}
