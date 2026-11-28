package br.com.asu.painel.access;

public final class AccessScope {
    private AccessScope() {}
    public enum Scope { REDE, UNIDADE, TURMA, PROPRIO }
    public record Grant(Scope scope, Integer unit, Integer schoolClass, Integer person) {}

    public static boolean allows(Grant grant, int unit, Integer schoolClass, Integer person) {
        if (grant == null || grant.scope() == null) return false;
        return switch (grant.scope()) {
            case REDE -> true;
            case UNIDADE -> grant.unit() != null && grant.unit() == unit;
            case TURMA -> grant.unit() != null && grant.unit() == unit
                    && grant.schoolClass() != null && grant.schoolClass().equals(schoolClass);
            case PROPRIO -> grant.unit() != null && grant.unit() == unit
                    && grant.person() != null && grant.person().equals(person);
        };
    }
}
