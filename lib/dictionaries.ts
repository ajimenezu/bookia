// Re-exported from Prisma so the dictionary keys always match the database enum.
export type { BusinessType } from "@prisma/client"
import type { BusinessType } from "@prisma/client"

export interface Terminology {
  staff: string
  staffPlural: string
  client: string
  clientPlural: string
  service: string
  servicePlural: string
  appointment: string
  appointmentPlural: string
  newStaff: string
  newClient: string
  newService: string
  newAppointment: string
  dashboardDesc: string
  businessName: string
  serviceGender: "m" | "f"
  staffGender: "m" | "f"
  clientGender: "m" | "f"
  appointmentGender: "m" | "f"
  bookVerb: string
  bookingVerb: string
  appointmentHistory: string
  viewBusiness: string
}

export const DICTIONARIES: Record<BusinessType, Terminology> = {
  BARBERIA: {
    staff: "Barbero",
    staffPlural: "Barberos",
    client: "Cliente",
    clientPlural: "Clientes",
    service: "Servicio",
    servicePlural: "Servicios",
    appointment: "Cita",
    appointmentPlural: "Citas",
    newStaff: "Nuevo Barbero",
    newClient: "Nuevo Cliente",
    newService: "Nuevo Servicio",
    newAppointment: "Nueva Cita",
    dashboardDesc: "Resumen de tu barbería hoy",
    businessName: "Barbería",
    serviceGender: "m",
    staffGender: "m",
    clientGender: "m",
    appointmentGender: "f",
    bookVerb: "Agendar",
    bookingVerb: "Agendando",
    appointmentHistory: "Historial de Citas",
    viewBusiness: "Ver barbería"
  },
  SALON_BELLEZA: {
    staff: "Estilista",
    staffPlural: "Estilistas",
    client: "Cliente",
    clientPlural: "Clientes",
    service: "Tratamiento",
    servicePlural: "Tratamientos",
    appointment: "Reserva",
    appointmentPlural: "Reservas",
    newStaff: "Nuevo Estilista",
    newClient: "Nuevo Cliente",
    newService: "Nuevo Tratamiento",
    newAppointment: "Nueva Reserva",
    dashboardDesc: "Resumen de tu salón hoy",
    businessName: "Salón de Belleza",
    serviceGender: "m",
    staffGender: "m",
    clientGender: "m",
    appointmentGender: "f",
    bookVerb: "Reservar",
    bookingVerb: "Reservando",
    appointmentHistory: "Historial de Reservas",
    viewBusiness: "Ver salón de belleza"
  },
  SPA: {
    staff: "Terapeuta",
    staffPlural: "Terapeutas",
    client: "Huésped",
    clientPlural: "Huéspedes",
    service: "Sesión",
    servicePlural: "Sesiones",
    appointment: "Cita",
    appointmentPlural: "Citas",
    newStaff: "Nuevo Terapeuta",
    newClient: "Nuevo Huésped",
    newService: "Nueva Sesión",
    newAppointment: "Nueva Cita",
    dashboardDesc: "Resumen de tu SPA hoy",
    businessName: "SPA",
    serviceGender: "f",
    staffGender: "m",
    clientGender: "m",
    appointmentGender: "f",
    bookVerb: "Agendar",
    bookingVerb: "Agendando",
    appointmentHistory: "Historial de Citas",
    viewBusiness: "Ver SPA"
  },
  CLINICA: {
    staff: "Especialista",
    staffPlural: "Especialistas",
    client: "Paciente",
    clientPlural: "Pacientes",
    service: "Consulta",
    servicePlural: "Consultas",
    appointment: "Cita",
    appointmentPlural: "Citas",
    newStaff: "Nuevo Especialista",
    newClient: "Nuevo Paciente",
    newService: "Nueva Consulta",
    newAppointment: "Nueva Cita",
    dashboardDesc: "Resumen de tu clínica hoy",
    businessName: "Clínica",
    serviceGender: "f",
    staffGender: "m",
    clientGender: "m",
    appointmentGender: "f",
    bookVerb: "Agendar",
    bookingVerb: "Agendando",
    appointmentHistory: "Historial de Citas",
    viewBusiness: "Ver clínica"
  }
}

import { cache } from "react"

export const getTerminology = cache((businessType: BusinessType = "BARBERIA"): Terminology => {
  return DICTIONARIES[businessType] || DICTIONARIES.BARBERIA
})
