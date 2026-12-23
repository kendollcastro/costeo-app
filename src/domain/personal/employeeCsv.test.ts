import { describe, it, expect } from 'vitest';
import { parseEmployeeCsv } from './employeeCsv';

describe('parseEmployeeCsv', () => {
    it('parses English headers, quoted fields and money formats', () => {
        const csv = [
            'full_name,display_name,position,area,hire_date,pay_type,receives_service_charge,meal_deduction,clock_user_id,monthly_salary,ccss_reported_monthly,notes',
            '"Pérez Ficticio, Ana",Ana,Cocinera,Cocina,2026-03-01,monthly,true,no,901,"₡350.000,50","200,000.00","Turno ""A"""',
        ].join('\n');

        const result = parseEmployeeCsv(csv);

        expect(result.errors).toEqual([]);
        expect(result.rows).toHaveLength(1);
        expect(result.rows[0]).toMatchObject({
            line: 2,
            full_name: 'Pérez Ficticio, Ana',
            display_name: 'Ana',
            position: 'Cocinera',
            area: 'Cocina',
            hire_date: '2026-03-01',
            pay_type: 'monthly',
            receives_service_charge: true,
            meal_deduction: false,
            clock_user_id: '901',
            monthly_salary: 350000.5,
            ccss_reported_monthly: 200000,
            notes: 'Turno "A"',
            active: true,
        });
    });

    it('accepts Spanish headers, semicolon delimiter and dd/mm/yyyy dates', () => {
        const csv = [
            '\uFEFFNombre;Puesto;Área;Fecha ingreso;Jornada;Recibe 10%;Rebajo comida;Reloj;Salario;Salario CCSS;Notas',
            'Rojas Muestra;Salón;Salón;05/01/2026;Medio tiempo;Sí;Sí;902;200.000,00;0;Ingreso enero',
            'Solis Demo;Cocina;Apoyo;2026-02-01;Por horas;No;No;;; ;',
        ].join('\r\n');

        const result = parseEmployeeCsv(csv);

        expect(result.errors).toEqual([]);
        expect(result.rows).toHaveLength(2);
        expect(result.rows[0]).toMatchObject({
            full_name: 'Rojas Muestra',
            position: 'Salón',
            area: 'Salón',
            hire_date: '2026-01-05',
            pay_type: 'half_time',
            receives_service_charge: true,
            meal_deduction: true,
            clock_user_id: '902',
            monthly_salary: 200000,
            ccss_reported_monthly: 0,
        });
        expect(result.rows[1]).toMatchObject({
            full_name: 'Solis Demo',
            pay_type: 'hourly',
            receives_service_charge: false,
            meal_deduction: false,
            active: true,
        });
        expect(result.rows[1].monthly_salary).toBeUndefined();
    });

    it('maps professional services and tabs', () => {
        const csv = 'nombre\tjornada\tsalario\nEjemplo Ficticio\tServicios profesionales\t500000';

        const result = parseEmployeeCsv(csv);

        expect(result.errors).toEqual([]);
        expect(result.rows[0]).toMatchObject({
            full_name: 'Ejemplo Ficticio',
            pay_type: 'professional',
            monthly_salary: 500000,
        });
    });

    it('collects row errors and still returns valid rows', () => {
        const csv = [
            'nombre,jornada,fecha ingreso,salario',
            ',mensual,2026-01-01,100',
            'Sin Jornada,rara,2026-01-01,100',
            'Fecha Mala,mensual,2026-02-31,100',
            'Monto Malo,mensual,2026-01-01,abc',
            'Válido Ficticio,por horas,2026-01-02,3500',
        ].join('\n');

        const result = parseEmployeeCsv(csv);

        expect(result.rows).toHaveLength(1);
        expect(result.rows[0].full_name).toBe('Válido Ficticio');
        expect(result.errors.map(e => e.line)).toEqual([2, 3, 4, 5]);
    });

    it('requires a name column', () => {
        const result = parseEmployeeCsv('puesto,area\nCocina,Cocina');

        expect(result.rows).toEqual([]);
        expect(result.errors).toHaveLength(1);
        expect(result.errors[0].message).toMatch(/nombre/i);
    });
});
