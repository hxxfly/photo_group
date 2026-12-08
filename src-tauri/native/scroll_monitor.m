#import <Cocoa/Cocoa.h>
#include <stdint.h>

typedef void (*scroll_callback)(double, double, uint64_t, uint64_t, bool);
static id monitor;

void install_scroll_monitor(scroll_callback callback) {
    if (monitor) return;
    monitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskScrollWheel handler:^NSEvent *(NSEvent *event) {
        if (event.window == NSApp.keyWindow && (event.phase || event.momentumPhase)) {
            bool control = (event.modifierFlags & NSEventModifierFlagControl) != 0;
            callback(-event.scrollingDeltaX, -event.scrollingDeltaY,
                     (uint64_t)event.phase, (uint64_t)event.momentumPhase, control);
        }
        return event;
    }];
}
