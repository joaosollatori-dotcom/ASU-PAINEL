package br.com.asu.painel.access;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import org.springframework.stereotype.Component;

/**
 * Cache curto e local para decisões de acesso. O banco continua sendo a fonte
 * de verdade; qualquer mutação de acesso invalida o cache inteiro para evitar
 * que uma revogação demore a chegar ao usuário.
 */
@Component
public class AccessCache {
    private final Map<String, Entry> entries = new ConcurrentHashMap<>();

    @SuppressWarnings("unchecked")
    public <T> T get(String key, long ttlMillis, Supplier<T> loader) {
        long now = System.currentTimeMillis();
        Entry current = entries.get(key);
        if (current != null && current.expiresAt() > now) return (T) current.value();
        T value = loader.get();
        entries.put(key, new Entry(value, now + Math.max(1_000, ttlMillis)));
        if (entries.size() > 5_000) entries.entrySet().removeIf(entry -> entry.getValue().expiresAt() <= now);
        return value;
    }

    public void invalidateAll() {
        entries.clear();
    }

    public void invalidatePrefix(String prefix) {
        entries.keySet().removeIf(key -> key.startsWith(prefix));
    }

    private record Entry(Object value, long expiresAt) {}
}
