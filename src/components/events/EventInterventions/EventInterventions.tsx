import { useEffect, useId, useState } from "react";

import {
  EventsError,
  getActingServices,
  getEventInterventions,
} from "../../../services/eventsService";
import type {
  ActingService,
  EventIntervention,
} from "../../../services/eventsService";

import CreateInterventionForm from "./CreateInterventionForm";

interface EventInterventionsProps {
  accessToken: string;
  eventId: number;
  onLogout: () => void;
  canCreate:boolean;
}

const formatter = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  dateStyle: "short",
  timeStyle: "short",
});

function formatDate(value: string | null): string {
  if (!value) return "Sin información";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Sin información"
    : formatter.format(date);
}

const serviceLabels: Record<string, string> = {
  policia: "Policía",
  bomberos: "Bomberos",
  transito: "Tránsito",
  same: "SAME",
};

function serviceName(
  id: number,
  services: ActingService[],
): string {
  const service = services.find((item) => item.id === id);

  if (!service) return `Servicio ID ${id} (nombre no disponible)`;

  return serviceLabels[service.nombre.toLowerCase()] ?? service.nombre;
}

export default function EventInterventions(
  props: EventInterventionsProps,
) {
  const [retry, setRetry] = useState(0);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function refreshList() {
    setShowForm(false);
    setRetry((value) => value + 1);
  }

  return (
    <>
      {props.canCreate && (
        <section className="event-detail__card">
          {message && <p role="status">{message}</p>}

          {showForm ? (
            <CreateInterventionForm
              accessToken={props.accessToken}
              eventId={props.eventId}
              onLogout={props.onLogout}
              onCancel={refreshList}
              onCreated={() => {
                setMessage("La intervención quedó registrada.");
                refreshList();
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setMessage(null);
                setShowForm(true);
              }}
            >
              Registrar intervención
            </button>
          )}
        </section>
      )}

      <EventInterventionsContent
        key={JSON.stringify([
          props.accessToken,
          props.eventId,
          retry,
        ])}
        {...props}
        onRetry={() => setRetry((value) => value + 1)}
      />
    </>
  );
}

function EventInterventionsContent({
  accessToken,
  eventId,
  onLogout,
  onRetry,
}: EventInterventionsProps & { onRetry: () => void }) {
  const headingId = useId();

  const [items, setItems] = useState<EventIntervention[]>([]);
  const [services, setServices] = useState<ActingService[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    void getEventInterventions(accessToken, eventId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;

        setItems(
          [...result].sort((a, b) => {
            const difference =
              Date.parse(b.fecha_creacion) - Date.parse(a.fecha_creacion);

            return Number.isFinite(difference) && difference !== 0
              ? difference
              : b.id - a.id;
          }),
        );
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;

        if (err instanceof EventsError && err.status === 401) {
          setExpired(true);
        }

        setError(
          err instanceof EventsError
            ? err.message
            : "No pudimos cargar las intervenciones.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    void getActingServices(accessToken, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setServices(result);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;

        const sessionExpired =
          err instanceof EventsError && err.status === 401;

        if (sessionExpired) setExpired(true);

        setCatalogError(
          sessionExpired
            ? err.message
            : "No pudimos cargar los nombres de los servicios. Se muestran sus identificadores.",
        );
      });

    return () => controller.abort();
  }, [accessToken, eventId]);

  return (
    <section
      className="event-detail__card"
      aria-labelledby={headingId}
      aria-busy={loading}
    >
      <h2 id={headingId}>Intervenciones</h2>

      {loading && <p role="status">Cargando intervenciones…</p>}

      {(error || catalogError) && (
        <div className="event-detail__error" role="alert">
          {error && <p>{error}</p>}
          {catalogError && <p>{catalogError}</p>}

          <button
            type="button"
            onClick={expired ? onLogout : onRetry}
          >
            {expired ? "Volver al login" : "Reintentar"}
          </button>
        </div>
      )}

      {!loading && !error && (
        items.length === 0 ? (
          <p>No hay intervenciones registradas para este evento.</p>
        ) : (
          <ol className="event-detail__history">
            {items.map((item) => (
              <li key={item.id}>
                <h3>
                  {serviceName(item.servicio_actuante_id, services)}
                </h3>

                <dl className="event-detail__grid">
                  <div>
                    <dt>Fecha y hora de asignación</dt>
                    <dd>{formatDate(item.asignado_en)}</dd>
                  </div>

                  <div>
                    <dt>Fecha y hora de arribo</dt>
                    <dd>{formatDate(item.arribo_en)}</dd>
                  </div>

                  <div>
                    <dt>Fecha y hora de finalización</dt>
                    <dd>{formatDate(item.cerrado_en)}</dd>
                  </div>

                  <div>
                    <dt>Fecha y hora de carga</dt>
                    <dd>{formatDate(item.fecha_creacion)}</dd>
                  </div>

                  <div className="event-detail__wide">
                    <dt>Notas de la intervención</dt>
                    <dd>{item.notas || "Sin información"}</dd>
                  </div>

                  <div className="event-detail__wide">
                    <dt>Resultado</dt>
                    <dd>{item.resultado || "Sin información"}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ol>
        )
      )}
    </section>
  );
}