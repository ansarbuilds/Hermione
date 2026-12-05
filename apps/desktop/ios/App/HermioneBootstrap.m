#import <Foundation/Foundation.h>
#include <stdbool.h>

extern void hermione_ios_free_string(char *ptr);
extern char *hermione_ios_drain_inbox(void);
extern bool hermione_ios_write_widget_snapshot(const char *json_ptr);
extern char *hermione_ios_foundation_status(void);
extern char *hermione_ios_foundation_complete(const char *sys_ptr, const char *prompt_ptr);
extern char *hermione_ios_iap_status(void);
extern char *hermione_ios_iap_purchase(const char *pid_ptr);
extern char *hermione_ios_iap_restore(void);

extern void hermione_rust_register_ios_bridge(
    void (*free_str)(char *),
    char *(*drain_inbox)(void),
    bool (*write_widgets)(const char *),
    char *(*foundation_status)(void),
    char *(*foundation_complete)(const char *, const char *),
    char *(*iap_status)(void),
    char *(*iap_purchase)(const char *),
    char *(*iap_restore)(void)
);

@interface HermioneIosBootstrap : NSObject
@end

@implementation HermioneIosBootstrap
+ (void)load {
    hermione_rust_register_ios_bridge(
        hermione_ios_free_string,
        hermione_ios_drain_inbox,
        hermione_ios_write_widget_snapshot,
        hermione_ios_foundation_status,
        hermione_ios_foundation_complete,
        hermione_ios_iap_status,
        hermione_ios_iap_purchase,
        hermione_ios_iap_restore
    );
}
@end
