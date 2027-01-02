// The parts of the PrusaLink v1 answers that are read. Nothing a printer sends is trusted to have these types.
export interface ApiInfo {
  serial?: unknown;
  name?: unknown;
  hostname?: unknown;
  nozzle_diameter?: unknown;
  mmu?: unknown;
}

export interface ApiStatus {
  printer?: {
    state?: unknown;
    temp_nozzle?: unknown;
    target_nozzle?: unknown;
    temp_bed?: unknown;
    target_bed?: unknown;
    status_printer?: { ok?: unknown; message?: unknown };
  };
  job?: { id?: unknown; progress?: unknown; time_remaining?: unknown; time_printing?: unknown };
  camera?: { id?: unknown };
}

export interface ApiFile {
  name?: unknown;
  display_name?: unknown;
  type?: unknown;
  size?: unknown;
  m_timestamp?: unknown;
  meta?: unknown;
  children?: unknown;
}

export interface ApiJob {
  id?: unknown;
  file?: ApiFile & { path?: unknown };
}

export interface ApiStorageList {
  storage_list?: { path?: unknown; available?: unknown; read_only?: unknown }[];
}
