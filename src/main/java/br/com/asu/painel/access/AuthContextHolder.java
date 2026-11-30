package br.com.asu.painel.access;

public final class AuthContextHolder {
    private static final ThreadLocal<AuthContext> HOLDER = new ThreadLocal<>();

    private AuthContextHolder() {}

    public static void set(AuthContext context) { HOLDER.set(context); }
    public static AuthContext get() { return HOLDER.get(); }
    public static AuthContext require() {
        AuthContext context = HOLDER.get();
        if (context == null) throw new UnauthorizedException("Autenticação necessária.");
        return context;
    }
    public static void clear() { HOLDER.remove(); }
}
