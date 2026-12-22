class Shown {
	constructor() {
		this.elem = document.createElement('div');
		document.body.append(this.elem);
	}
}

/** A component small enough to read at a glance: a message that takes itself down after `timeout`. */
export default class Toast extends Shown {
	constructor({ timeout = 4000 } = {}) {
		super();
		if (timeout) setTimeout(() => this.elem.remove(), timeout);
	}
}
