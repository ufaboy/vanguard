/**
 * Ownership tree for everything a scenario attempt or one of its phases creates. Closing a scope
 * closes its children first, then runs its disposers newest first. Pure: no engine, DOM or three.
 */
export class Scope {
  /** @param {Scope | null} parent */
  constructor(parent = null) {
    this.parent = parent;
    this.closed = Boolean(parent?.closed);
    this.children = new Set();
    this.disposers = [];
    if (parent && !this.closed) parent.children.add(this);
  }

  child() {
    return new Scope(this);
  }

  /**
   * Registers a disposer; returns a function that unregisters it without running it.
   * On a closed scope the disposer runs at once.
   * @param {() => void} disposer
   */
  add(disposer) {
    if (this.closed) {
      disposer();
      return () => {};
    }
    this.disposers.push(disposer);
    return () => {
      const i = this.disposers.indexOf(disposer);
      if (i >= 0) this.disposers.splice(i, 1);
    };
  }

  /** Closes children, then runs disposers; rethrows the first disposer error after all ran. */
  close() {
    if (this.closed) return;
    this.closed = true;
    let firstError = null;
    for (const child of [...this.children]) {
      try {
        child.close();
      } catch (error) {
        firstError ??= error;
      }
    }
    this.children.clear();
    this.parent?.children.delete(this);
    const disposers = this.disposers.splice(0);
    for (let i = disposers.length - 1; i >= 0; i--) {
      try {
        disposers[i]();
      } catch (error) {
        firstError ??= error;
      }
    }
    if (firstError) throw firstError;
  }
}
