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

export function exportEventsCsv(events: EventRecord[]): void {
  if (events.length === 0) {
    throw new Error("Seleccioná al menos un evento para exportar.");
  }

  const headers = [
    "Número de evento",
    "Área",
    "Tipo",
    "Descripción",
    "Dirección",
    "Fecha de ocurrencia",
    "Hora de ocurrencia (Argentina)",
    "Turno",
    "Servicio actuante",
    "Estado",
  ];

  const rows = events.map((event) => {
    const [date, time] = dateParts(event.fecha_ocurrencia);

    return [
      event.numero_evento,
      event.area === "videoseguridad"
        ? "Centro de Monitoreo"
        : label(event.area),
      label(event.tipo_evento),
      event.descripcion,
      event.direccion,
      date,
      time,
      label(event.turno),
      label(event.servicio_actuante),
      label(event.estado),
    ];
  });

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

export async function exportEventsExcel(events: EventRecord[]): Promise<void> {
  if (events.length === 0) {
    throw new Error("Seleccioná al menos un evento para exportar.");
  }

  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();

  workbook.creator = "Municipalidad de Rauch";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Eventos COM");

  sheet.columns = [
    { header: "Número de evento", key: "number", width: 20 },
    { header: "Área", key: "area", width: 24 },
    { header: "Tipo", key: "type", width: 26 },
    { header: "Descripción", key: "description", width: 50 },
    { header: "Dirección", key: "address", width: 35 },
    { header: "Fecha de ocurrencia", key: "date", width: 24 },
    { header: "Hora (Argentina)", key: "time", width: 20 },
    { header: "Turno", key: "shift", width: 18 },
    { header: "Servicio actuante", key: "service", width: 24 },
    { header: "Estado", key: "status", width: 18 },
  ];

  for (const event of events) {
    const [date, time] = dateParts(event.fecha_ocurrencia);

    sheet.addRow({
      number: event.numero_evento,
      area:
        event.area === "videoseguridad"
          ? "Centro de Monitoreo"
          : label(event.area),
      type: label(event.tipo_evento),
      description: event.descripcion ?? "",
      address: event.direccion ?? "",
      date,
      time,
      shift: label(event.turno),
      service: label(event.servicio_actuante),
      status: label(event.estado),
    });
  }

  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: events.length + 1, column: 10 },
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