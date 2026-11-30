package br.com.asu.painel.people;

import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import java.time.LocalDate;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
public class PeopleService {
    private final JdbcClient jdbc;
    private final NetworkService network;
    public PeopleService(JdbcClient jdbc, NetworkService network) { this.jdbc = jdbc; this.network = network; }

    public record Person(int id, int unit, String category, String name, String email, String phone,
                         String birth, String education, String contract, boolean hasPhoto) {}
    public record Photo(byte[] data, String mimeType) {}
    public record PersonInput(@NotBlank String category, @NotBlank String name, @Email String email,
                              String phone, LocalDate birth, String education, String contract) {}

    public List<Person> search(int unit, String query, String category, String missing) {
        network.requireUnit(unit);
        String term = "%" + clean(query).toLowerCase() + "%";
        return jdbc.sql("""
                SELECT id,unit,category,name,coalesce(email,'') email,coalesce(phone,'') phone,
                       coalesce(birth,'') birth,coalesce(education,'') education,coalesce(contract,'') contract,
                       (photo IS NOT NULL) hasPhoto
                FROM people
                WHERE unit=:unit
                  AND (:category='' OR category=:category OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person=people.id AND pr.role=:category))
                  AND (:term='%%' OR lower(name) LIKE :term OR lower(coalesce(email,'')) LIKE :term OR coalesce(phone,'') LIKE :term)
                  AND (:missing='' OR (:missing='email' AND coalesce(email,'')='') OR (:missing='phone' AND coalesce(phone,'')=''))
                ORDER BY name
                """).param("unit", unit).param("category", clean(category)).param("term", term).param("missing", clean(missing))
                .query(Person.class).list();
    }

    public Person require(int unit, int id) {
        return jdbc.sql("""
                SELECT id,unit,category,name,coalesce(email,'') email,coalesce(phone,'') phone,
                       coalesce(birth,'') birth,coalesce(education,'') education,coalesce(contract,'') contract,
                       (photo IS NOT NULL) hasPhoto
                FROM people WHERE unit=:unit AND id=:id
                """).param("unit", unit).param("id", id).query(Person.class).optional()
                .orElseThrow(() -> new NotFoundException("Pessoa não encontrada nesta unidade."));
    }

    @Transactional
    public Person create(int unit, PersonInput input) {
        network.requireUnit(unit);
        int id = jdbc.sql("""
                INSERT INTO people(unit,category,name,email,phone,birth,education,contract)
                VALUES (:unit,:category,:name,:email,:phone,:birth,:education,:contract) RETURNING id
                """).param("unit", unit).param("category", input.category().trim()).param("name", input.name().trim())
                .param("email", clean(input.email())).param("phone", clean(input.phone()))
                .param("birth", input.birth() == null ? "" : input.birth().toString())
                .param("education", clean(input.education())).param("contract", clean(input.contract()))
                .query(Integer.class).single();
        return require(unit, id);
    }

    @Transactional
    public Person update(int unit, int id, PersonInput input) {
        Person current = require(unit, id);
        if (!current.category().equals(input.category())) throw new br.com.asu.painel.common.BusinessException("A categoria deste cadastro não pode ser alterada sem revisar seus vínculos.");
        jdbc.sql("""
                UPDATE people SET category=:category,name=:name,email=:email,phone=:phone,birth=:birth,
                  education=:education,contract=:contract WHERE unit=:unit AND id=:id
                """).param("unit", unit).param("id", id).param("category", input.category().trim())
                .param("name", input.name().trim()).param("email", clean(input.email())).param("phone", clean(input.phone()))
                .param("birth", input.birth() == null ? "" : input.birth().toString())
                .param("education", input.education() == null ? current.education() : clean(input.education())).param("contract", input.contract() == null ? current.contract() : clean(input.contract())).update();
        return require(unit, id);
    }

    public record RolesInput(java.util.List<String> roles) {}
    public List<String> roles(int unit, int id) {
        Person person = require(unit,id);
        var roles = new java.util.LinkedHashSet<String>();roles.add(person.category());
        roles.addAll(jdbc.sql("SELECT role FROM person_roles WHERE person=:id ORDER BY role").param("id",id).query(String.class).list());
        return List.copyOf(roles);
    }
    @Transactional
    public List<String> addRoles(int unit, int id, RolesInput input) {
        Person person = require(unit,id);
        if(input.roles()==null)throw new br.com.asu.painel.common.BusinessException("Selecione os papéis.");
        for(String role:input.roles()){
            if(!List.of("Aluno","Responsável","Professor","Funcionário","Fornecedor").contains(role))throw new br.com.asu.painel.common.BusinessException("Papel inválido.");
            if("Aluno".equals(role) && person.birth().isBlank())throw new br.com.asu.painel.common.BusinessException("Complete o nascimento antes de vincular como participante.");
            jdbc.sql("INSERT INTO person_roles(person,role) VALUES (:id,:role) ON CONFLICT DO NOTHING").param("id",id).param("role",role).update();
        }
        return roles(unit,id);
    }

    public void savePhoto(int unit, int id, MultipartFile file) {
        require(unit, id);
        Photo photo = readPhoto(file);
        int changed = jdbc.sql("""
                UPDATE people SET photo=:data,photo_mime=:mime,photo_updated_at=now()
                WHERE unit=:unit AND id=:id
                """).param("data", photo.data()).param("mime", photo.mimeType())
                .param("unit", unit).param("id", id).update();
        if (changed == 0) throw new NotFoundException("Pessoa não encontrada nesta unidade.");
    }

    public Photo photo(int unit, int id) {
        require(unit, id);
        return jdbc.sql("""
                SELECT photo data,photo_mime mime_type FROM people
                WHERE unit=:unit AND id=:id AND photo IS NOT NULL
                """).param("unit", unit).param("id", id).query((rs, rowNum) ->
                new Photo(rs.getBytes("data"), rs.getString("mime_type"))).optional()
                .orElseThrow(() -> new NotFoundException("Esta pessoa ainda não possui foto."));
    }

    public void removePhoto(int unit, int id) {
        require(unit, id);
        jdbc.sql("UPDATE people SET photo=NULL,photo_mime='',photo_updated_at=now() WHERE unit=:unit AND id=:id")
                .param("unit", unit).param("id", id).update();
    }

    private Photo readPhoto(MultipartFile file) {
        if (file == null || file.isEmpty()) throw new br.com.asu.painel.common.BusinessException("Selecione uma imagem.");
        if (file.getSize() > 2 * 1024 * 1024) throw new br.com.asu.painel.common.BusinessException("A foto deve ter no máximo 2 MB.");
        String mime = file.getContentType() == null ? "" : file.getContentType().toLowerCase();
        if (!List.of("image/jpeg", "image/png", "image/webp").contains(mime)) {
            throw new br.com.asu.painel.common.BusinessException("Envie uma imagem JPEG, PNG ou WebP.");
        }
        try {
            return new Photo(file.getBytes(), mime);
        } catch (java.io.IOException error) {
            throw new br.com.asu.painel.common.BusinessException("Não foi possível ler a imagem enviada.");
        }
    }

    public List<Person> duplicateContacts(int unit) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT p.id,p.unit,p.category,p.name,coalesce(p.email,'') email,coalesce(p.phone,'') phone,
                       coalesce(p.birth,'') birth,coalesce(p.education,'') education,coalesce(p.contract,'') contract,
                       (p.photo IS NOT NULL) hasPhoto
                FROM people p WHERE p.unit=:unit AND (
                  (coalesce(p.email,'')<>'' AND EXISTS (SELECT 1 FROM people x WHERE x.unit=p.unit AND x.id<>p.id AND lower(x.email)=lower(p.email))) OR
                  (coalesce(p.phone,'')<>'' AND EXISTS (SELECT 1 FROM people x WHERE x.unit=p.unit AND x.id<>p.id AND x.phone=p.phone)))
                ORDER BY p.name
                """).param("unit", unit).query(Person.class).list();
    }

    private static String clean(String value) { return value == null ? "" : value.trim(); }
}
