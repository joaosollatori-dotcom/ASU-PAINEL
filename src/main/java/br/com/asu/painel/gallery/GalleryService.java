package br.com.asu.painel.gallery;

import br.com.asu.painel.common.BusinessException;
import br.com.asu.painel.common.NotFoundException;
import br.com.asu.painel.network.NetworkService;
import java.time.LocalDate;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
public class GalleryService {
    private final JdbcClient jdbc;
    private final NetworkService network;

    public GalleryService(JdbcClient jdbc, NetworkService network) {
        this.jdbc = jdbc;
        this.network = network;
    }

    public record GalleryItem(long id, int unit, Long eventId, String eventTitle, String title, String description,
                              LocalDate eventDate, String mediaType, String mimeType, boolean hasFile, String url,
                              String createdAt) {}

    public record GalleryInput(String title, String description, String eventDate, Long eventId, String mediaType,
                               String url) {}

    public record Media(byte[] data, String mimeType) {}

    public List<GalleryItem> list(int unit, Long eventId) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT g.id,g.unit,g.event_id,e.title event_title,g.title,g.description,g.event_date,
                       g.media_type,g.mime_type,(g.data IS NOT NULL) has_file,g.url,g.created_at
                FROM unit_gallery g LEFT JOIN unit_events e ON e.id=g.event_id
                WHERE g.unit=:unit AND (:eventId IS NULL OR g.event_id=:eventId)
                ORDER BY g.event_date DESC NULLS LAST,g.created_at DESC
                """).param("unit", unit).param("eventId", eventId).query(GalleryItem.class).list();
    }

    @Transactional
    public GalleryItem create(int unit, GalleryInput input, MultipartFile file) {
        network.requireUnit(unit);
        if (input == null || blank(input.title())) throw new BusinessException("Informe um título para a mídia.");
        String mediaType = clean(input.mediaType()).toUpperCase();
        if (!List.of("IMAGE", "VIDEO").contains(mediaType)) throw new BusinessException("Tipo de mídia inválido.");
        if (input.eventId() != null) {
            boolean event = Boolean.TRUE.equals(jdbc.sql("SELECT EXISTS(SELECT 1 FROM unit_events WHERE id=:id AND unit=:unit)")
                    .param("id", input.eventId()).param("unit", unit).query(Boolean.class).single());
            if (!event) throw new BusinessException("Evento inválido para esta unidade.");
        }
        byte[] data = null;
        String mime = "";
        String url = clean(input.url());
        if ("IMAGE".equals(mediaType)) {
            if (file != null && !file.isEmpty()) {
                if (file.getSize() > 5 * 1024 * 1024) throw new BusinessException("A imagem deve ter no máximo 5 MB.");
                mime = clean(file.getContentType()).toLowerCase();
                if (!List.of("image/jpeg", "image/png", "image/webp").contains(mime)) {
                    throw new BusinessException("Envie uma imagem JPEG, PNG ou WebP.");
                }
                try { data = file.getBytes(); }
                catch (java.io.IOException error) { throw new BusinessException("Não foi possível ler a imagem enviada."); }
            } else if (!validUrl(url)) {
                throw new BusinessException("Envie uma imagem ou informe uma URL de imagem.");
            }
        } else if (!validUrl(url)) {
            throw new BusinessException("Informe uma URL de vídeo válida.");
        }
        LocalDate eventDate = parseDate(input.eventDate());
        int id = jdbc.sql("""
                INSERT INTO unit_gallery(unit,event_id,title,description,event_date,media_type,url,mime_type,data)
                VALUES (:unit,:event,:title,:description,:date,:type,:url,:mime,:data) RETURNING id
                """).param("unit", unit).param("event", input.eventId()).param("title", input.title().trim())
                .param("description", clean(input.description())).param("date", eventDate)
                .param("type", mediaType).param("url", url).param("mime", mime).param("data", data)
                .query(Integer.class).single();
        return list(unit, null).stream().filter(item -> item.id() == id).findFirst().orElseThrow();
    }

    public Media file(int unit, long id) {
        network.requireUnit(unit);
        return jdbc.sql("""
                SELECT data,mime_type FROM unit_gallery
                WHERE unit=:unit AND id=:id AND data IS NOT NULL
                """).param("unit", unit).param("id", id).query((rs, rowNum) ->
                new Media(rs.getBytes("data"), rs.getString("mime_type"))).optional()
                .orElseThrow(() -> new NotFoundException("Arquivo de galeria não encontrado."));
    }

    @Transactional
    public void delete(int unit, long id) {
        network.requireUnit(unit);
        int changed = jdbc.sql("DELETE FROM unit_gallery WHERE unit=:unit AND id=:id")
                .param("unit", unit).param("id", id).update();
        if (changed == 0) throw new NotFoundException("Mídia não encontrada nesta unidade.");
    }

    private static boolean validUrl(String value) {
        return value != null && (value.startsWith("https://") || value.startsWith("http://"));
    }

    private static LocalDate parseDate(String value) {
        if (blank(value)) return null;
        try { return LocalDate.parse(value.trim()); }
        catch (RuntimeException error) { throw new BusinessException("Data do evento inválida."); }
    }

    private static String clean(String value) { return value == null ? "" : value.trim(); }
    private static boolean blank(String value) { return value == null || value.isBlank(); }
}
