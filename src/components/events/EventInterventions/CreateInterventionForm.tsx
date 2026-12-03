import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import ActingServiceSelect from "../ActingServiceSelect/ActingServiceSelect";
import {
  createEventIntervention,
  EventsError,
} from "../../../services/eventsService";

interface Props {
  accessToken: string;
  eventId: number;
  onCreated: () => void;
  onCancel: () => void;
  onLogout: () => void;
}

function argentinaDate(value: string): string | undefined {
  return value ? `${value}:00-03:00` : undefined;
}

export default function CreateInterventionForm({
  accessToken,
  eventId,
  onCreated,
  onCancel,
  onLogout,
}: Props) {
  const [serviceId, setServiceId] = useState("");
  const [saving, setSaving] = useState(false);
  const [expired, setExpired] = useState(false);
  const [mustCheckList, setMustCheckList] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitting = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current || expired || mustCheckList) return;

    const data = new FormData(event.currentTarget);
    const get = (field: string) => String(data.get(field) ?? "").trim();

    const id = Number(serviceId);

    if (!Number.isSafeInteger(id) || id <= 0) {
      setError("Seleccioná el servicio que intervino.");
      return;
    }

    const assigned = argentinaDate(get("assigned"));
    const arrived = argentinaDate(get("arrived"));
    const finished = argentinaDate(get("finished"));

    const dates = [assigned, arrived, finished].filter(
      (value): value is string => value !== undefined,
    );

    if (dates.some((value) => !Number.isFinite(Date.parse(value)))) {
      setError("Revisá las fechas y horas ingresadas.");
      return;
    }

    if (
      (assigned && arrived && Date.parse(arrived) < Date.parse(assigned)) ||
      (arrived && finished && Date.parse(finished) < Date.parse(arrived)) ||
      (assigned && finished && Date.parse(finished) < Date.parse(assigned))
    ) {
      setError(
        "Los horarios deben respetar el orden: asignación, arribo y finalización.",
      );
      return;
    }

    submitting.current = true;
    setSaving(true);
    setError(null);

    try {
      await createEventIntervention(accessToken, eventId, {
        servicio_actuante_id: id,
        asignado_en: assigned,
        arribo_en: arrived,
        cerrado_en: finished,
        notas: get("notes") || undefined,
        resultado: get("result") || undefined,
      });

      if (mounted.current) onCreated();
    } catch (err: unknown) {
      if (!mounted.current) return;

      const uncertain =
        err instanceof TypeError ||
        err instanceof SyntaxError ||
        (err instanceof EventsError && err.status >= 500);

      setExpired(err instanceof EventsError && err.status === 401);
      setMustCheckList(uncertain);

      setError(
        uncertain
          ? "No pudimos confirmar el guardado. Cerrá el formulario y consultá nuevamente las intervenciones antes de repetir la carga."
          : err instanceof EventsError
            ? err.message
            : "No pudimos registrar la intervención.",
      );
    } finally {
      submitting.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  const blocked = saving || expired || mustCheckList;

  return (
    <form
      className="event-detail__intervention-form"
      onSubmit={handleSubmit}
      aria-busy={saving}
    >
      <h3>Registrar intervención</h3>

      <p>
        Seleccioná el servicio que intervino. Los horarios, las notas y el
        resultado son opcionales. Ingresá los horarios de Argentina.
      </p>

      <fieldset disabled={blocked}>
        <legend>Datos de la intervención</legend>

        <div className="event-detail__grid">
          <ActingServiceSelect
            accessToken={accessToken}
            value={serviceId}
            onChange={setServiceId}
            disabled={blocked}
            onSessionExpired={onLogout}
          />

          <label>
            Fecha y hora de asignación
            <input name="assigned" type="datetime-local" step="60" />
          </label>

          <label>
            Fecha y hora de arribo
            <input name="arrived" type="datetime-local" step="60" />
          </label>

          <label>
            Fecha y hora de finalización
            <input name="finished" type="datetime-local" step="60" />
          </label>

          <label className="event-detail__wide">
            Notas de la intervención
            <textarea name="notes" rows={4} />
          </label>

          <label className="event-detail__wide">
            Resultado
            <textarea name="result" rows={3} />
          </label>
        </div>
      </fieldset>

      {error && (
        <div className="event-detail__error" role="alert">
          <p>{error}</p>
          {expired && (
            <button type="button" onClick={onLogout}>
              Volver al login
            </button>
          )}
        </div>
      )}

      <div className="event-detail__actions">
        <button type="button" onClick={onCancel} disabled={saving}>
          {mustCheckList ? "Cerrar y consultar intervenciones" : "Cancelar"}
        </button>

        <button type="submit" disabled={blocked || !serviceId}>
          {saving ? "Guardando…" : "Guardar intervención"}
        </button>
      </div>
    </form>
  );
}