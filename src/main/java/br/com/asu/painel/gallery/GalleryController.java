package br.com.asu.painel.gallery;

import br.com.asu.painel.access.RequirePermission;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/units/{unitId}/gallery")
public class GalleryController {
    private final GalleryService service;

    public GalleryController(GalleryService service) {
        this.service = service;
    }

    @GetMapping
    @RequirePermission("gallery.read")
    List<GalleryService.GalleryItem> list(@PathVariable int unitId,
                                          @RequestParam(required = false) Long eventId) {
        return service.list(unitId, eventId);
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @RequirePermission("gallery.manage")
    GalleryService.GalleryItem create(@PathVariable int unitId,
                                      @RequestParam(defaultValue = "") String title,
                                      @RequestParam(defaultValue = "") String description,
                                      @RequestParam(required = false) String eventDate,
                                      @RequestParam(required = false) Long eventId,
                                      @RequestParam(defaultValue = "IMAGE") String mediaType,
                                      @RequestParam(defaultValue = "") String url,
                                      @RequestParam(required = false) MultipartFile file) {
        return service.create(unitId, new GalleryService.GalleryInput(title, description, eventDate, eventId,
                mediaType, url), file);
    }

    @GetMapping("/{id}/file")
    @RequirePermission("gallery.read")
    ResponseEntity<byte[]> file(@PathVariable int unitId, @PathVariable long id) {
        GalleryService.Media media = service.file(unitId, id);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(media.mimeType()))
                .cacheControl(CacheControl.maxAge(1, TimeUnit.HOURS).cachePrivate())
                .body(media.data());
    }

    @DeleteMapping("/{id}")
    @RequirePermission("gallery.manage")
    ResponseEntity<Void> delete(@PathVariable int unitId, @PathVariable long id) {
        service.delete(unitId, id);
        return ResponseEntity.noContent().build();
    }
}
