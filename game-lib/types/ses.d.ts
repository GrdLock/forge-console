/** The few SES globals the worker uses (SES installs them when it is imported). */
declare function lockdown(options?: Record<string, unknown>): void;
declare function harden<T>(value: T): T;
declare class Compartment {
  constructor(globals?: Record<string, unknown>);
  evaluate(code: string): unknown;
}
