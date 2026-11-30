package br.com.asu.painel.meetings;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/v1/units/{unit}/classes/{schoolClass}/meetings")
public class MeetingsController {
    private final MeetingsService service;
    public MeetingsController(MeetingsService service){this.service=service;}
    @GetMapping List<MeetingsService.Meeting> list(@PathVariable int unit,@PathVariable int schoolClass){return service.list(unit,schoolClass);}
    @PostMapping MeetingsService.Meeting create(@PathVariable int unit,@PathVariable int schoolClass,@Valid @RequestBody MeetingsService.MeetingInput input){return service.create(unit,schoolClass,input);}
    @PutMapping("/{meeting}") MeetingsService.Meeting update(@PathVariable int unit,@PathVariable int schoolClass,@PathVariable int meeting,@Valid @RequestBody MeetingsService.MeetingInput input){return service.update(unit,schoolClass,meeting,input);}
    @GetMapping("/{meeting}/attendance") List<MeetingsService.Attendance> attendance(@PathVariable int unit,@PathVariable int schoolClass,@PathVariable int meeting){return service.attendance(unit,schoolClass,meeting);}
    @PutMapping("/{meeting}/attendance") List<MeetingsService.Attendance> save(@PathVariable int unit,@PathVariable int schoolClass,@PathVariable int meeting,@Valid @RequestBody MeetingsService.AttendanceBatch input){return service.save(unit,schoolClass,meeting,input);}
}
