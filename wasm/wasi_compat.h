#ifndef WASM_WASI_COMPAT_H
#define WASM_WASI_COMPAT_H

#ifdef __wasi__
#include <pwd.h>
#include <sys/types.h>
#include <stddef.h>

static inline uid_t wasi_geteuid(void) { return 0; }
static inline int wasi_setuid(uid_t uid) { (void)uid; return 0; }
#define geteuid() wasi_geteuid()
#define setuid(u) wasi_setuid(u)

static struct passwd _wasi_pw = {
    .pw_name = "www",
    .pw_passwd = "*",
    .pw_uid = 0,
    .pw_gid = 0,
    .pw_gecos = "PHP WASM User",
    .pw_dir = "/",
    .pw_shell = "/bin/sh"
};

static inline struct passwd *wasi_getpwuid(uid_t uid) {
    (void)uid;
    return &_wasi_pw;
}

static inline struct passwd *wasi_getpwnam(const char *name) {
    (void)name;
    return &_wasi_pw;
}

#define getpwuid(u) wasi_getpwuid(u)
#define getpwnam(n) wasi_getpwnam(n)

static inline int wasi_system_stub(const char *cmd) {
    (void)cmd;
    return 0;
}
#define system(cmd) wasi_system_stub(cmd)
#endif

#endif
