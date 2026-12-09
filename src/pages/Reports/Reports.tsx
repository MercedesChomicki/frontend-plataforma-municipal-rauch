import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";

import { EventsError, getEvents } from "../../services/eventsService";

import type { EventRecord } from "../../services/eventsService";
import {
  EVENT_EXPORT_COLUMNS,
  exportEventsCsv,
  exportEventsExcel,
} from "../../utils/exportEventsCsv";

import type { EventExportColumn } from "../../utils/exportEventsCsv";

import "./Reports.scss";

interface ReportsProps {
  accessToken: string;
  onLogout: () => void;
}

interface Filters {
  from: string;
  to: string;
  type: string;
  service: string;
  status: string;
  shift: string;
}

interface CountItem {
  label: string;
  value: number;
}

interface GeneratedReport {
  filters: Filters;
  generatedAt: string;
  events: EventRecord[];
  open: number;
  closed: number;
  cancelled: number;
  byType: CountItem[];
  byService: CountItem[];
  daily: CountItem[];
}

const TIME_ZONE = "America/Argentina/Buenos_Aires";
const PAGE_SIZE = 10;

const calendarFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timestampFormatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function dayKey(value: string | Date): string | null {
  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) return null;

  const parts = calendarFormatter.formatToParts(date);

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

function displayDay(value: string): string {
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

function label(value: string): string {
  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function initialFilters(): Filters {
  const today = dayKey(new Date())!;

  return {
    from: `${today.slice(0, 7)}-01`,
    to: today,
    type: "",
    service: "",
    status: "",
    shift: "",
  };
}

function options(values: Array<string | null>): string[] {
  return [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ].sort((a, b) => a.localeCompare(b, "es"));
}

function groupBy(
  events: EventRecord[],
  getLabel: (event: EventRecord) => string,
): CountItem[] {
  const counts = new Map<string, number>();

  for (const event of events) {
    const key = getLabel(event);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([name, value]) => ({
      label: name,
      value,
    }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "es"));
}

function daysInPeriod(from: string, to: string): number {
  return (
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000 +
    1
  );
}

function buildReport(events: EventRecord[], filters: Filters): GeneratedReport {
  const matching = events
    .filter((event) => {
      if (!event.fecha_ocurrencia) return false;

      const key = dayKey(event.fecha_ocurrencia);

      if (!key || key < filters.from || key > filters.to) {
        return false;
      }

      return (
        (!filters.type || event.tipo_evento === filters.type) &&
        (!filters.service || event.servicio_actuante === filters.service) &&
        (!filters.status || event.estado === filters.status) &&
        (!filters.shift || event.turno === filters.shift)
      );
    })
    .sort(
      (a, b) =>
        new Date(b.fecha_ocurrencia!).getTime() -
          new Date(a.fecha_ocurrencia!).getTime() || b.id - a.id,
    );

  const dailyCounts = new Map<string, number>();

  for (const event of matching) {
    const key = dayKey(event.fecha_ocurrencia!)!;
    dailyCounts.set(key, (dailyCounts.get(key) ?? 0) + 1);
  }

  const daily = Array.from(
    { length: daysInPeriod(filters.from, filters.to) },
    (_, index) => {
      // Operación sobre días calendario, sin convertirlos a hora local.
      const date = new Date(`${filters.from}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + index);

      const key = date.toISOString().slice(0, 10);

      return {
        label: displayDay(key),
        value: dailyCounts.get(key) ?? 0,
      };
    },
  );

  return {
    filters: { ...filters },
    generatedAt: new Date().toISOString(),
    events: matching,
    open: matching.filter((event) => event.estado === "abierto").length,
    closed: matching.filter((event) => event.estado === "cerrado").length,
    cancelled: matching.filter((event) => event.estado === "anulado").length,

    byType: groupBy(matching, (event) => label(event.tipo_evento)),

    byService: groupBy(matching, (event) =>
      event.servicio_actuante
        ? label(event.servicio_actuante)
        : "Sin servicio informado",
    ),

    daily,
  };
}

function CountChart({ data }: { data: CountItem[] }) {
  const maximum = Math.max(1, ...data.map((item) => item.value));

  if (data.length === 0) {
    return <p>No hay eventos para los criterios elegidos.</p>;
  }

  return (
    <ul className="reports-page__bars">
      {data.map((item) => (
        <li
          key={item.label}
          className={item.value === 0 ? "reports-page__zero-day" : undefined}
        >
          <div className="reports-page__bar-heading">
            <span>{item.label}</span>
            <strong>{item.value}</strong>
          </div>

          <div className="reports-page__track" aria-hidden="true">
            <span style={{ width: `${(item.value / maximum) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Reports({ accessToken, onLogout }: ReportsProps) {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [report, setReport] = useState<GeneratedReport | null>(null);

  const [consultation, setConsultation] = useState<GeneratedReport | null>(
    null,
  );

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [isExporting, setIsExporting] = useState(false);
  const exporting = useRef(false);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [version, setVersion] = useState(0);

  const [isGenerating, setIsGenerating] = useState(false);
  const generationPending = useRef(false);
  const generationController = useRef<AbortController | null>(null);

  const [page, setPage] = useState(1);

  const reportRef = useRef<HTMLElement | null>(null);

  const [showEmptyDays, setShowEmptyDays] = useState(false);

  const [exportColumns, setExportColumns] = useState<EventExportColumn[]>(() =>
    EVENT_EXPORT_COLUMNS.map((column) => column.id),
  );

  useEffect(() => {
    if (!report) return;

    const frame = window.requestAnimationFrame(() => {
      const element = reportRef.current;
      if (!element) return;

      element.focus({ preventScroll: true });
      element.scrollIntoView({
        behavior: "instant",
        block: "start",
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [report]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      setIsLoading(true);
      setLoadError(null);
      setActionError(null);
      setMessage(null);
      setSessionExpired(false);
      setReport(null);
      setConsultation(null);
      setSelected(new Set());
      setEvents([]);

      try {
        const result = await getEvents(accessToken, controller.signal);

        if (active) setEvents(result);
      } catch (err: unknown) {
        if (!active) return;

        setSessionExpired(err instanceof EventsError && err.status === 401);

        setLoadError(
          err instanceof EventsError
            ? err.message
            : "No pudimos cargar los datos del reporte. Intentá nuevamente.",
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
      controller.abort();
    };
  }, [accessToken, version]);

  useEffect(() => {
    return () => {
      generationController.current?.abort();
      generationController.current = null;
      generationPending.current = false;
    };
  }, [accessToken]);

  function changeFilter(field: keyof Filters, value: string) {
    setFilters((previous) => ({ ...previous, [field]: value }));
    setActionError(null);
    setMessage(null);
    setConsultation(null);
    setSelected(new Set());
    setReport(null);
    setPage(1);
  }

  function resetFilters() {
    if (isLoading || generationPending.current) return;

    setFilters(initialFilters());
    setActionError(null);
    setMessage("Filtros restablecidos al mes actual.");
    setConsultation(null);
    setSelected(new Set());
    setReport(null);
    setPage(1);
  }

  const reportEvents = consultation?.events ?? [];

  const selectedEvents = reportEvents.filter((event) => selected.has(event.id));

  const allSelected =
    reportEvents.length > 0 &&
    reportEvents.every((event) => selected.has(event.id));

  function toggleSelection(id: number) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

    setReport(null);
    setMessage(null);
    setActionError(null);
  }

  function toggleAll() {
    setSelected(
      allSelected ? new Set() : new Set(reportEvents.map((event) => event.id)),
    );

    setReport(null);
    setMessage(null);
    setActionError(null);
  }

  function generateSelectedReport() {
    if (!consultation || selectedEvents.length === 0) return;

    const generated = buildReport(selectedEvents, consultation.filters);

    setReport({
      ...generated,
      generatedAt: consultation.generatedAt,
    });

    setActionError(null);
    setMessage(
      `Informe generado con ${selectedEvents.length} evento(s) seleccionados.`,
    );
  }

  const pageCount = Math.max(1, Math.ceil(reportEvents.length / PAGE_SIZE));

  const currentPage = Math.min(page, pageCount);

  const visibleEvents = reportEvents.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const firstVisible =
    reportEvents.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;

  const lastVisible = Math.min(currentPage * PAGE_SIZE, reportEvents.length);

  const pendingChanges =
    report !== null &&
    (Object.keys(filters) as Array<keyof Filters>).some(
      (key) => filters[key] !== report.filters[key],
    );

  const withoutOccurrence = events.filter(
    (event) => !event.fecha_ocurrencia || !dayKey(event.fecha_ocurrencia),
  ).length;

  async function generate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (generationPending.current || isLoading || loadError || sessionExpired) {
      return;
    }

    setActionError(null);
    setMessage(null);

    // Conservamos los criterios correspondientes a esta solicitud.
    const appliedFilters = { ...filters };

    const days = daysInPeriod(appliedFilters.from, appliedFilters.to);

    if (
      !appliedFilters.from ||
      !appliedFilters.to ||
      !Number.isFinite(days) ||
      days < 1
    ) {
      setActionError("Ingresá un período válido.");
      return;
    }

    if (days > 366) {
      setActionError(
        "Seleccioná un período de hasta 366 días para este reporte.",
      );
      return;
    }

    const controller = new AbortController();

    generationController.current = controller;
    generationPending.current = true;

    setIsGenerating(true);
    setSessionExpired(false);

    // El informe anterior deja de estar disponible mientras consultamos.
    setReport(null);
    setPage(1);

    setConsultation(null);
    setSelected(new Set());

    try {
      const freshEvents = await getEvents(accessToken, controller.signal);

      if (controller.signal.aborted) return;

      const consultedAt = new Date().toISOString();

      const nextReport = buildReport(freshEvents, appliedFilters);

      setEvents(freshEvents);

      setConsultation({
        ...nextReport,
        generatedAt: consultedAt,
      });

      setMessage(
        `Se encontraron ${nextReport.events.length} evento(s). Seleccioná cuáles incluir en el informe.`,
      );
    } catch (err: unknown) {
      if (controller.signal.aborted) return;

      const expired = err instanceof EventsError && err.status === 401;

      setSessionExpired(expired);

      setActionError(
        err instanceof EventsError
          ? err.message
          : "No pudimos consultar los datos para generar el reporte. Intentá nuevamente.",
      );
    } finally {
      if (generationController.current === controller) {
        generationController.current = null;
        generationPending.current = false;
        setIsGenerating(false);
      }
    }
  }

  function toggleExportColumn(id: EventExportColumn) {
    if (exporting.current) return;

    setExportColumns((previous) => {
      if (previous.includes(id)) {
        return previous.filter((column) => column !== id);
      }

      return [...previous, id];
    });

    setActionError(null);
    setMessage(null);
  }

  async function download(format: "csv" | "xlsx") {
    if (
      exportColumns.length === 0 ||
      !report ||
      pendingChanges ||
      report.events.length === 0 ||
      exporting.current ||
      sessionExpired
    ) {
      return;
    }

    exporting.current = true;
    setIsExporting(true);
    setActionError(null);
    setMessage(null);

    try {
      if (format === "xlsx") {
        await exportEventsExcel(report.events, exportColumns);
      } else {
        exportEventsCsv(report.events, exportColumns);
      }

      setMessage(
        `Se solicitó la descarga de ${report.events.length} evento(s) en ${format === "xlsx" ? "Excel" : "CSV"}.`,
      );
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "No pudimos generar la descarga.",
      );
    } finally {
      exporting.current = false;
      setIsExporting(false);
    }
  }

  return (
    <main className="reports-page">
      <div className="reports-page__container">
        <header className="reports-page__heading">
          <div>
            <p className="reports-page__eyebrow">
              Centro de Monitoreo · Municipalidad de Rauch
            </p>

            <h1>Reportes</h1>

            <p className="reports-page__intro">
              Analizá los eventos de tu área y generá informes por período.
            </p>
          </div>
        </header>

        {isLoading && (
          <p role="status">Cargando datos para generar reportes…</p>
        )}

        {loadError && (
          <div className="reports-page__error" role="alert">
            <p>{loadError}</p>

            <button
              type="button"
              onClick={
                sessionExpired
                  ? onLogout
                  : () => setVersion((value) => value + 1)
              }
            >
              {sessionExpired ? "Volver al login" : "Reintentar"}
            </button>
          </div>
        )}

        <form className="reports-page__screen-only" onSubmit={generate}>
          <fieldset
            disabled={
              isLoading ||
              isGenerating ||
              Boolean(loadError) ||
              sessionExpired ||
              isExporting
            }
          >
            <legend>Criterios del reporte</legend>

            <div className="reports-page__filters">
              <label>
                Ocurrencia desde *
                <input
                  required
                  type="date"
                  value={filters.from}
                  onChange={(e) => changeFilter("from", e.target.value)}
                />
              </label>

              <label>
                Ocurrencia hasta *
                <input
                  required
                  type="date"
                  min={filters.from || undefined}
                  value={filters.to}
                  onChange={(e) => changeFilter("to", e.target.value)}
                />
              </label>

              <label>
                Tipo
                <select
                  value={filters.type}
                  onChange={(e) => changeFilter("type", e.target.value)}
                >
                  <option value="">Todos</option>
                  {options(events.map((event) => event.tipo_evento)).map(
                    (value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ),
                  )}
                </select>
              </label>

              <label>
                Servicio
                <select
                  value={filters.service}
                  onChange={(e) => changeFilter("service", e.target.value)}
                >
                  <option value="">Todos</option>
                  {options(events.map((event) => event.servicio_actuante)).map(
                    (value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ),
                  )}
                </select>
              </label>

              <label>
                Estado
                <select
                  value={filters.status}
                  onChange={(e) => changeFilter("status", e.target.value)}
                >
                  <option value="">Todos</option>
                  <option value="abierto">Abierto</option>
                  <option value="cerrado">Cerrado</option>
                </select>
              </label>

              <label>
                Turno
                <select
                  value={filters.shift}
                  onChange={(event) =>
                    changeFilter("shift", event.target.value)
                  }
                >
                  <option value="">Todos</option>
                  <option value="matutino">Matutino</option>
                  <option value="vespertino">Vespertino</option>
                  <option value="nocturno">Nocturno</option>
                </select>
              </label>

              <div className="reports-page__filter-actions">
                <button type="button" onClick={resetFilters}>
                  Restablecer filtros
                </button>

                <button type="submit" className="reports-page__primary">
                  {isGenerating ? "Consultando…" : "Consultar eventos"}
                </button>
              </div>
            </div>
          </fieldset>
        </form>

        {isGenerating && (
          <p className="reports-page__screen-only" role="status">
            Consultando eventos…
          </p>
        )}

        {actionError && (
          <div className="reports-page__error" role="alert">
            <p>{actionError}</p>

            {sessionExpired && (
              <button type="button" onClick={onLogout}>
                Volver al login
              </button>
            )}
          </div>
        )}

        {message && (
          <p className="reports-page__screen-only" role="status">
            {message}
          </p>
        )}

        {pendingChanges && (
          <p className="reports-page__notice" role="status">
            Modificaste los filtros. Generá el reporte nuevamente para
            aplicarlos.
          </p>
        )}

        {!isLoading &&
          !isGenerating &&
          !loadError &&
          !actionError &&
          !consultation && (
            <p>Elegí los criterios y presioná Consultar eventos.</p>
          )}
        {consultation && (
          <article className="reports-page__card reports-page__screen-only">
            <h2 id="report-events-heading">
              Eventos encontrados ({reportEvents.length})
            </h2>

            <p>
              Seleccioná los eventos que querés incluir. La selección se
              conserva al cambiar de página y se limpia al modificar los filtros
              o consultar nuevamente.
            </p>

            <div className="reports-page__selection-actions">
              <button
                type="button"
                onClick={toggleAll}
                disabled={reportEvents.length === 0 || isExporting}
              >
                {allSelected
                  ? "Quitar selección"
                  : "Seleccionar todos los resultados"}
              </button>

              <span role="status">
                Seleccionados: {selectedEvents.length} de {reportEvents.length}
              </span>

              <button
                type="button"
                className="reports-page__primary"
                onClick={generateSelectedReport}
                disabled={selectedEvents.length === 0 || isExporting}
              >
                Generar informe con seleccionados
              </button>
            </div>

            <div
              className="reports-page__table"
              role="region"
              aria-labelledby="report-events-heading"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Selección</th>
                    <th scope="col">Número</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Fecha y hora de ocurrencia</th>
                    <th scope="col">Servicio</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>

                <tbody>
                  {visibleEvents.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        No hay eventos para los criterios del informe.
                      </td>
                    </tr>
                  ) : (
                    visibleEvents.map((event) => {
                      const occurrence = event.fecha_ocurrencia
                        ? new Date(event.fecha_ocurrencia)
                        : null;

                      const validOccurrence =
                        occurrence !== null &&
                        !Number.isNaN(occurrence.getTime());

                      return (
                        <tr key={event.id}>
                          <td>
                            <input
                              type="checkbox"
                              checked={selected.has(event.id)}
                              disabled={isExporting}
                              onChange={() => toggleSelection(event.id)}
                              aria-label={`Incluir evento ${event.numero_evento} en el informe`}
                            />
                          </td>
                          <td>{event.numero_evento}</td>

                          <td>{label(event.tipo_evento)}</td>

                          <td>
                            {validOccurrence ? (
                              <time
                                dateTime={event.fecha_ocurrencia ?? undefined}
                              >
                                {timestampFormatter.format(occurrence)}
                              </time>
                            ) : (
                              "Sin fecha válida"
                            )}
                          </td>

                          <td>
                            {event.servicio_actuante
                              ? label(event.servicio_actuante)
                              : "Sin servicio informado"}
                          </td>

                          <td>{label(event.estado)}</td>

                          <td>
                            <Link
                              to={`/eventos/${event.id}`}
                              className="reports-page__detail-link"
                              aria-label={`Ver detalle del evento ${event.numero_evento}`}
                            >
                              Ver detalle ↗
                            </Link>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {reportEvents.length > 0 && (
              <nav
                className="reports-page__pagination"
                aria-label="Paginación de eventos del reporte"
              >
                <span role="status">
                  Mostrando {firstVisible}–{lastVisible} de{" "}
                  {reportEvents.length}
                </span>

                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  Anterior
                </button>

                <span>
                  Página {currentPage} de {pageCount}
                </span>

                <button
                  type="button"
                  disabled={currentPage === pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Siguiente
                </button>
              </nav>
            )}
          </article>
        )}

        {report && (
          <section
            ref={reportRef}
            className="reports-page__generated"
            aria-labelledby="report-title"
            tabIndex={-1}
          >
            <div className="reports-page__card">
              <h2 id="report-title">Informe de eventos de COM</h2>

              <p>
                Este informe incluye únicamente los{" "}
                <strong>{report.events.length} eventos seleccionados</strong>.
                Los indicadores, gráficos y descargas corresponden a ese
                conjunto.
              </p>

              <p>
                <strong>Ocurrencia:</strong> {displayDay(report.filters.from)}{" "}
                al {displayDay(report.filters.to)}.
              </p>

              <p>
                <strong>Tipo:</strong>{" "}
                {report.filters.type ? label(report.filters.type) : "Todos"}
                {" · "}
                <strong>Servicio:</strong>{" "}
                {report.filters.service
                  ? label(report.filters.service)
                  : "Todos"}
                {" · "}
                <strong>Estado:</strong>{" "}
                {report.filters.status ? label(report.filters.status) : "Todos"}
                {" · "}
                <strong>Turno:</strong>{" "}
                {report.filters.shift ? label(report.filters.shift) : "Todos"}
              </p>

              <p>
                Datos consultados el{" "}
                <time dateTime={report.generatedAt}>
                  {timestampFormatter.format(new Date(report.generatedAt))}
                </time>
                . Horario argentino.
              </p>

              <p>
                Los estados corresponden al momento de la consulta, no al estado
                que tenían los eventos al finalizar el período.
              </p>

              {withoutOccurrence > 0 && (
                <p>
                  Hay {withoutOccurrence} registro(s) en los datos consultados
                  sin una fecha de ocurrencia válida. No se incluyen en este
                  informe.
                </p>
              )}

              <fieldset
                className="reports-page__export-options reports-page__screen-only"
                disabled={isExporting || sessionExpired}
              >
                <legend>Columnas para Excel y CSV</legend>

                <p>
                  Elegí qué información incluir en las descargas. Esta selección
                  no modifica los gráficos ni el PDF.
                </p>

                <div className="reports-page__export-columns">
                  {EVENT_EXPORT_COLUMNS.map((column) => (
                    <label key={column.id}>
                      <input
                        type="checkbox"
                        checked={exportColumns.includes(column.id)}
                        onChange={() => toggleExportColumn(column.id)}
                      />
                      {column.label}
                    </label>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setExportColumns(
                      EVENT_EXPORT_COLUMNS.map((column) => column.id),
                    );
                    setActionError(null);
                    setMessage(null);
                  }}
                >
                  Seleccionar todas las columnas
                </button>

                {exportColumns.length === 0 && (
                  <p role="status">
                    Seleccioná al menos una columna para habilitar Excel y CSV.
                  </p>
                )}
              </fieldset>

              <div className="reports-page__actions reports-page__screen-only">
                <button
                  type="button"
                  onClick={() => void download("xlsx")}
                  disabled={
                    pendingChanges ||
                    isExporting ||
                    sessionExpired ||
                    exportColumns.length === 0
                  }
                >
                  {isExporting
                    ? "Preparando descarga…"
                    : `Descargar Excel (${report.events.length})`}
                </button>

                <button
                  type="button"
                  onClick={() => void download("csv")}
                  disabled={
                    pendingChanges ||
                    isExporting ||
                    sessionExpired ||
                    exportColumns.length === 0
                  }
                >
                  Descargar CSV ({report.events.length})
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={pendingChanges || isExporting || sessionExpired}
                >
                  Imprimir / Guardar PDF
                </button>
              </div>
            </div>

            <div
              className="reports-page__indicators"
              aria-label="Resumen del conjunto filtrado"
            >
              {[
                ["Total", report.events.length],
                ["Abiertos", report.open],
                ["Cerrados", report.closed],
              ].map(([name, value]) => (
                <article className="reports-page__card" key={name}>
                  <h3>{name}</h3>
                  <strong className="reports-page__value">{value}</strong>
                </article>
              ))}

              {report.cancelled > 0 && (
                <article className="reports-page__card">
                  <h3>Anulados</h3>
                  <strong className="reports-page__value">
                    {report.cancelled}
                  </strong>
                </article>
              )}
            </div>

            <div className="reports-page__charts">
              <article className="reports-page__card">
                <h2>Distribución por tipo</h2>
                <CountChart data={report.byType} />
              </article>

              <article className="reports-page__card">
                <h2>Distribución por servicio</h2>
                <CountChart data={report.byService} />
              </article>
            </div>

            <article className="reports-page__card">
              <h2>Evolución diaria</h2>

              <label className="reports-page__daily-toggle reports-page__screen-only">
                <input
                  type="checkbox"
                  checked={showEmptyDays}
                  onChange={(event) => setShowEmptyDays(event.target.checked)}
                />
                Mostrar días sin eventos
              </label>

              <p>
                {showEmptyDays
                  ? "Cantidad de eventos por día de ocurrencia, incluyendo los días sin eventos."
                  : "Cantidad de eventos por día de ocurrencia. Se muestran únicamente los días con eventos del conjunto seleccionado."}
              </p>

              <div
                className="reports-page__daily"
                role="region"
                aria-label="Evolución diaria del período"
                tabIndex={0}
              >
                <CountChart
                  data={
                    showEmptyDays
                      ? report.daily
                      : report.daily.filter((item) => item.value > 0)
                  }
                />
              </div>
            </article>
          </section>
        )}
      </div>
    </main>
  );
}
