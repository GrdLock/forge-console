# Takes out of a log line anything that looks like a key, a token or a code before boot-failed
# saves it for recovery (session 22). Lines are kept; only the values go. Plain ERE with '#' as
# the delimiter, no POSIX classes or escapes, so recovery (device/src/recovery/scrub.ts) and its
# test can apply the same rules in JavaScript.
s#(sk|xai|pk|rk|ghp|gho)[-_][A-Za-z0-9_-]{6,}#[removed]#g
s#([Bb]earer|[Bb]asic|[Tt]oken) +[A-Za-z0-9._~+/=-]{6,}#\1 [removed]#g
s#(([Aa]pi[-_]?)?([Kk]ey|KEY|[Tt]oken|TOKEN|[Ss]ecret|SECRET|[Pp]assword|PASSWORD|[Pp]in|PIN|[Cc]ode|CODE)"?'? *[:=] *"?'?)[^"' ,;&]+#\1[removed]#g
s#[0-9a-fA-F]{32,}#[removed]#g
s#[A-Za-z0-9+_-]{32,}={0,2}#[removed]#g
s#[0-9][0-9 -]{10,}[0-9]#[removed]#g
