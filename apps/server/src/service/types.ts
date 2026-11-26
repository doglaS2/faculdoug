/** Executor de comando externo, injetável para os testes não mexerem no sistema. */
export type Exec = (cmd: string, args: string[]) => { code: number; stdout: string };

export interface ServiceFs {
  writeFile(path: string, content: string): void;
  removeFile(path: string): void;
  mkdir(path: string): void;
  exists(path: string): boolean;
}

export interface ServiceEnv {
  repoRoot: string;
  nodePath: string;
  dataDir: string;
  homeDir: string;
  exec: Exec;
  fs: ServiceFs;
  /** `GET /api/health` respondeu `app:'faculdoug'`? */
  isRunning: () => Promise<boolean>;
  print: (line: string) => void;
}

export interface ServiceImpl {
  install(env: ServiceEnv): number;
  uninstall(env: ServiceEnv): number;
  status(env: ServiceEnv): number | Promise<number>;
}

export const STATUS_TEXT = {
  notInstalled: 'não instalado',
  running: 'instalado e rodando',
  stopped: 'instalado, mas parado',
} as const;
