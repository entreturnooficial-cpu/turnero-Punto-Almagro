import readline from 'node:readline';

/** Pregunta algo por la consola. */
export function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    }),
  );
}

/**
 * Pregunta algo secreto (una frase o una contraseña) sin mostrarlo mientras se escribe.
 * Lee tecla por tecla en modo crudo, así la consola no repite lo que se escribe (en Windows,
 * readline solo no alcanzaba). Sin una terminal interactiva no se puede ocultar: se avisa antes.
 */
export function askSecret(question) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    return ask(`${question}(atención: se va a ver lo que escribas) `);
  }
  return new Promise((resolve) => {
    let value = '';
    const finish = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      resolve(value);
    };
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') return finish();
        if (ch === '\u0003') {
          // Ctrl+C: se corta todo, como en cualquier otra pregunta.
          stdin.setRawMode(false);
          stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u0008' || ch === '\u007f') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdout.write(question);
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}
