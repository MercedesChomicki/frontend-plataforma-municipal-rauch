import type { EventRecord } from "../services/eventsService";

const TIME_ZONE = "America/Argentina/Buenos_Aires";

const dateFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const timeFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function label(value: string | null): string {
  if (!value) return "";

  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function dateParts(value: string | null): [string, string] {
  if (!value) return ["", ""];

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return ["", ""];
  }

  return [dateFormatter.format(date), timeFormatter.format(date)];
}

function csvCell(value: string | number | null): string {
  let text = String(value ?? "");

  // Evita que un texto del evento se interprete como una fórmula.
  // eslint-disable-next-line no-control-regex -- Detección intencional de caracteres de control en campos CSV.
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

function fileTimestamp(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return (
    `${get("year")}-${get("month")}-${get("day")}` +
    `_${get("hour")}-${get("minute")}-${get("second")}`
  );
}

export type EventExportColumn =
  | "number"
  | "area"
  | "type"
  | "description"
  | "address"
  | "date"
  | "time"
  | "shift"
  | "service"
  | "status";

interface ExportColumnDefinition {
  id: EventExportColumn;
  label: string;
  width: number;
  getValue: (event: EventRecord) => string | number;
}

export const EVENT_EXPORT_COLUMNS: readonly ExportColumnDefinition[] = [
  {
    id: "number",
    label: "Número de evento",
    width: 20,
    getValue: (event) => event.numero_evento,
  },
  {
    id: "area",
    label: "Área",
    width: 24,
    getValue: (event) =>
      event.area === "videoseguridad"
        ? "Centro de Monitoreo"
        : label(event.area),
  },
  {
    id: "type",
    label: "Tipo",
    width: 26,
    getValue: (event) => label(event.tipo_evento),
  },
  {
    id: "description",
    label: "Descripción",
    width: 50,
    getValue: (event) => event.descripcion ?? "",
  },
  {
    id: "address",
    label: "Dirección",
    width: 35,
    getValue: (event) => event.direccion ?? "",
  },
  {
    id: "date",
    label: "Fecha de ocurrencia",
    width: 24,
    getValue: (event) => dateParts(event.fecha_ocurrencia)[0],
  },
  {
    id: "time",
    label: "Hora de ocurrencia (Argentina)",
    width: 30,
    getValue: (event) => dateParts(event.fecha_ocurrencia)[1],
  },
  {
    id: "shift",
    label: "Turno",
    width: 18,
    getValue: (event) => label(event.turno),
  },
  {
    id: "service",
    label: "Servicio actuante",
    width: 24,
    getValue: (event) => label(event.servicio_actuante),
  },
  {
    id: "status",
    label: "Estado",
    width: 18,
    getValue: (event) => label(event.estado),
  },
];

function resolveColumns(
  selectedColumns?: readonly EventExportColumn[],
): readonly ExportColumnDefinition[] {
  const columns =
    selectedColumns === undefined
      ? EVENT_EXPORT_COLUMNS
      : EVENT_EXPORT_COLUMNS.filter((column) =>
          selectedColumns.includes(column.id),
        );

  if (columns.length === 0) {
    throw new Error("Seleccioná al menos una columna para exportar.");
  }

  return columns;
}

export function exportEventsCsv(
  events: EventRecord[],
  selectedColumns?: readonly EventExportColumn[],
): void {
  if (events.length === 0) {
    throw new Error("Seleccioná al menos un evento para exportar.");
  }

  const columns = resolveColumns(selectedColumns);

  const headers = columns.map((column) => column.label);

  const rows = events.map((event) =>
    columns.map((column) => column.getValue(event)),
  );

  const csv = [headers, ...rows]
    .map((row) => row.map(csvCell).join(";"))
    .join("\r\n");

  // BOM UTF-8 para conservar tildes al abrir el archivo en Excel.
  const blob = new Blob(["\uFEFF", csv], {
    type: "text/csv;charset=utf-8;",
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  try {
    link.href = url;
    link.download = `eventos_COM_${fileTimestamp()}.csv`;

    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();

    // Permite que el navegador inicie la descarga antes de liberar la URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function exportEventsExcel(
  events: EventRecord[],
  selectedColumns?: readonly EventExportColumn[],
): Promise<void> {
  if (events.length === 0) {
    throw new Error("Seleccioná al menos un evento para exportar.");
  }

  const columns = resolveColumns(selectedColumns);

  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();

  workbook.creator = "Municipalidad de Rauch";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Eventos COM");

  sheet.columns = columns.map((column) => ({
    header: column.label,
    key: column.id,
    width: column.width,
  }));

  for (const event of events) {
    sheet.addRow(columns.map((column) => column.getValue(event)));
  }

  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: events.length + 1, column: columns.length },
  };

  sheet.getRow(1).font = {
    bold: true,
    color: { argb: "FFFFFFFF" },
  };

  sheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF176E76" },
  };

  sheet.eachRow((row) => {
    row.alignment = { vertical: "top", wrapText: true };
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const bytes = new Uint8Array(buffer.byteLength);
  bytes.set(new Uint8Array(buffer));

  const blob = new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  try {
    link.href = url;
    link.download = `eventos_COM_${fileTimestamp()}.xlsx`;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
