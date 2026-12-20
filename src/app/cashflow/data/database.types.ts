export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      annuities: {
        Row: {
          amount_as_at: string
          annual_amount: number
          case_id: string
          client_id: string
          created_at: string
          end_date: string | null
          guarantee_years: number | null
          id: string
          increase_cap: number | null
          increase_rate: number | null
          increase_type: string
          joint_life_person_id: string | null
          joint_life_rate: number | null
          owner_id: string
          person_id: string
          provider: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_as_at: string
          annual_amount: number
          case_id: string
          client_id: string
          created_at?: string
          end_date?: string | null
          guarantee_years?: number | null
          id?: string
          increase_cap?: number | null
          increase_rate?: number | null
          increase_type?: string
          joint_life_person_id?: string | null
          joint_life_rate?: number | null
          owner_id?: string
          person_id: string
          provider: string
          updated_at?: string
        }
        Update: {
          amount_as_at?: string
          annual_amount?: number
          case_id?: string
          client_id?: string
          created_at?: string
          end_date?: string | null
          guarantee_years?: number | null
          id?: string
          increase_cap?: number | null
          increase_rate?: number | null
          increase_type?: string
          joint_life_person_id?: string | null
          joint_life_rate?: number | null
          owner_id?: string
          person_id?: string
          provider?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "annuities_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "annuities_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "annuities_joint_life_person_id_client_id_fkey"
            columns: ["joint_life_person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "annuities_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      asset_ownership: {
        Row: {
          asset_id: string
          case_id: string
          client_id: string
          created_at: string
          owner_id: string
          person_id: string
          share: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          case_id: string
          client_id: string
          created_at?: string
          owner_id?: string
          person_id: string
          share: number
          updated_at?: string
        }
        Update: {
          asset_id?: string
          case_id?: string
          client_id?: string
          created_at?: string
          owner_id?: string
          person_id?: string
          share?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_ownership_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "asset_ownership_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "asset_ownership_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "asset_ownership_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      asset_types: {
        Row: {
          auto_fund_default: boolean
          category: string
          code: string
          default_funding_priority: number | null
          default_growth_key: string | null
          label: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          auto_fund_default?: boolean
          category: string
          code: string
          default_funding_priority?: number | null
          default_growth_key?: string | null
          label: string
          sort_order?: number
        }
        Update: {
          auto_fund_default?: boolean
          category?: string
          code?: string
          default_funding_priority?: number | null
          default_growth_key?: string | null
          label?: string
          sort_order?: number
        }
        Relationships: []
      }
      assets: {
        Row: {
          annual_charge: number | null
          asset_type: string
          case_id: string
          category: string
          client_id: string
          created_at: string
          current_value: number
          growth_rate: number | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          risk_level: number | null
          scenario_id: string | null
          updated_at: string
          value_as_at: string
        }
        ComputedFields: never
        Insert: {
          annual_charge?: number | null
          asset_type: string
          case_id: string
          category: string
          client_id: string
          created_at?: string
          current_value: number
          growth_rate?: number | null
          id?: string
          name: string
          notes?: string | null
          owner_id?: string
          risk_level?: number | null
          scenario_id?: string | null
          updated_at?: string
          value_as_at: string
        }
        Update: {
          annual_charge?: number | null
          asset_type?: string
          case_id?: string
          category?: string
          client_id?: string
          created_at?: string
          current_value?: number
          growth_rate?: number | null
          id?: string
          name?: string
          notes?: string | null
          owner_id?: string
          risk_level?: number | null
          scenario_id?: string | null
          updated_at?: string
          value_as_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "assets_asset_type_category_fkey"
            columns: ["asset_type", "category"]
            isOneToOne: false
            referencedRelation: "asset_types"
            referencedColumns: ["code", "category"]
          },
          {
            foreignKeyName: "assets_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "assets_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "assets_scenario_fk"
            columns: ["scenario_id", "case_id"]
            isOneToOne: false
            referencedRelation: "scenarios"
            referencedColumns: ["id", "case_id"]
          },
        ]
      }
      assumption_overrides: {
        Row: {
          case_id: string | null
          created_at: string
          from_tax_year: number | null
          id: string
          key: string
          note: string | null
          owner_id: string
          scenario_id: string | null
          scope: string
          to_tax_year: number | null
          updated_at: string
          uprate_by: string | null
          value: number
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          created_at?: string
          from_tax_year?: number | null
          id?: string
          key: string
          note?: string | null
          owner_id?: string
          scenario_id?: string | null
          scope: string
          to_tax_year?: number | null
          updated_at?: string
          uprate_by?: string | null
          value: number
        }
        Update: {
          case_id?: string | null
          created_at?: string
          from_tax_year?: number | null
          id?: string
          key?: string
          note?: string | null
          owner_id?: string
          scenario_id?: string | null
          scope?: string
          to_tax_year?: number | null
          updated_at?: string
          uprate_by?: string | null
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "assumption_overrides_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "assumption_overrides_scenario_id_case_id_fkey"
            columns: ["scenario_id", "case_id"]
            isOneToOne: false
            referencedRelation: "scenarios"
            referencedColumns: ["id", "case_id"]
          },
        ]
      }
      bond_details: {
        Row: {
          allowance_available: number | null
          asset_id: string
          case_id: string
          category: string
          created_at: string
          gains_taxed: number
          owner_id: string
          updated_at: string
          withdrawals_to_date: number
          wrapper: string
        }
        ComputedFields: never
        Insert: {
          allowance_available?: number | null
          asset_id: string
          case_id: string
          category?: string
          created_at?: string
          gains_taxed?: number
          owner_id?: string
          updated_at?: string
          withdrawals_to_date?: number
          wrapper: string
        }
        Update: {
          allowance_available?: number | null
          asset_id?: string
          case_id?: string
          category?: string
          created_at?: string
          gains_taxed?: number
          owner_id?: string
          updated_at?: string
          withdrawals_to_date?: number
          wrapper?: string
        }
        Relationships: [
          {
            foreignKeyName: "bond_details_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: true
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "bond_details_asset_id_category_fkey"
            columns: ["asset_id", "category"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "category"]
          },
          {
            foreignKeyName: "bond_details_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      bond_premiums: {
        Row: {
          amount: number
          asset_id: string
          case_id: string
          created_at: string
          id: string
          owner_id: string
          premium_date: string
          segments: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          asset_id: string
          case_id: string
          created_at?: string
          id?: string
          owner_id?: string
          premium_date: string
          segments?: number
          updated_at?: string
        }
        Update: {
          amount?: number
          asset_id?: string
          case_id?: string
          created_at?: string
          id?: string
          owner_id?: string
          premium_date?: string
          segments?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bond_premiums_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "bond_details"
            referencedColumns: ["asset_id", "case_id"]
          },
          {
            foreignKeyName: "bond_premiums_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      case_person_profiles: {
        Row: {
          age_at_death: number | null
          attitude_to_risk: number | null
          capital_losses_bf: number
          case_id: string
          client_id: string
          created_at: string
          id: string
          lsa_used: number
          lsdba_used: number
          mpaa_triggered_on: string | null
          owner_id: string
          pension_protection: string
          person_id: string
          protected_amount: number | null
          protected_lsa: number | null
          protected_lsdba: number | null
          section24_finance_costs_bf: number
          small_pots_taken: number
          unused_aa1: number | null
          unused_aa2: number | null
          unused_aa3: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          age_at_death?: number | null
          attitude_to_risk?: number | null
          capital_losses_bf?: number
          case_id: string
          client_id: string
          created_at?: string
          id?: string
          lsa_used?: number
          lsdba_used?: number
          mpaa_triggered_on?: string | null
          owner_id?: string
          pension_protection?: string
          person_id: string
          protected_amount?: number | null
          protected_lsa?: number | null
          protected_lsdba?: number | null
          section24_finance_costs_bf?: number
          small_pots_taken?: number
          unused_aa1?: number | null
          unused_aa2?: number | null
          unused_aa3?: number | null
          updated_at?: string
        }
        Update: {
          age_at_death?: number | null
          attitude_to_risk?: number | null
          capital_losses_bf?: number
          case_id?: string
          client_id?: string
          created_at?: string
          id?: string
          lsa_used?: number
          lsdba_used?: number
          mpaa_triggered_on?: string | null
          owner_id?: string
          pension_protection?: string
          person_id?: string
          protected_amount?: number | null
          protected_lsa?: number | null
          protected_lsdba?: number | null
          section24_finance_costs_bf?: number
          small_pots_taken?: number
          unused_aa1?: number | null
          unused_aa2?: number | null
          unused_aa3?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "case_person_profiles_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "case_person_profiles_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "case_person_profiles_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      cases: {
        Row: {
          archived_at: string | null
          client_id: string
          cloned_from_case_id: string | null
          created_at: string
          id: string
          name: string
          notes: string | null
          owner_id: string
          start_tax_year: number
          status: string
          updated_at: string
          valuation_date: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          client_id: string
          cloned_from_case_id?: string | null
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          owner_id?: string
          start_tax_year: number
          status?: string
          updated_at?: string
          valuation_date: string
        }
        Update: {
          archived_at?: string | null
          client_id?: string
          cloned_from_case_id?: string | null
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          owner_id?: string
          start_tax_year?: number
          status?: string
          updated_at?: string
          valuation_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "cases_client_id_owner_id_fkey"
            columns: ["client_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "cases_cloned_from_case_id_owner_id_fkey"
            columns: ["cloned_from_case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      cash_details: {
        Row: {
          account_type: string
          asset_id: string
          case_id: string
          category: string
          created_at: string
          end_date: string | null
          interest_rate: number | null
          is_cash_isa: boolean
          is_premium_bonds: boolean
          keep_at_least: number | null
          owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_type?: string
          asset_id: string
          case_id: string
          category?: string
          created_at?: string
          end_date?: string | null
          interest_rate?: number | null
          is_cash_isa?: boolean
          is_premium_bonds?: boolean
          keep_at_least?: number | null
          owner_id?: string
          updated_at?: string
        }
        Update: {
          account_type?: string
          asset_id?: string
          case_id?: string
          category?: string
          created_at?: string
          end_date?: string | null
          interest_rate?: number | null
          is_cash_isa?: boolean
          is_premium_bonds?: boolean
          keep_at_least?: number | null
          owner_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_details_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "cash_details_asset_id_category_fkey"
            columns: ["asset_id", "category"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "category"]
          },
          {
            foreignKeyName: "cash_details_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      client_opens: {
        Row: {
          client_id: string
          last_opened_at: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          last_opened_at?: string
          owner_id?: string
        }
        Update: {
          client_id?: string
          last_opened_at?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_opens_client_id_owner_id_fkey"
            columns: ["client_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      clients: {
        Row: {
          adviser_reference: string | null
          archived_at: string | null
          created_at: string
          id: string
          name: string
          notes: string | null
          owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adviser_reference?: string | null
          archived_at?: string | null
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          owner_id?: string
          updated_at?: string
        }
        Update: {
          adviser_reference?: string | null
          archived_at?: string | null
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          owner_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      contributions: {
        Row: {
          asset_id: string | null
          case_id: string
          charity_name: string | null
          client_id: string
          created_at: string
          employee_amount_is_net: boolean
          employee_basis: string | null
          employee_value: number | null
          employer_basis: string | null
          employer_value: number | null
          employment_income_id: string | null
          employment_type: string
          end_tax_year: number | null
          escalation_rate: number | null
          escalation_type: string
          frequency: string
          id: string
          method: string
          owner_id: string
          person_id: string
          start_tax_year: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          case_id: string
          charity_name?: string | null
          client_id: string
          created_at?: string
          employee_amount_is_net?: boolean
          employee_basis?: string | null
          employee_value?: number | null
          employer_basis?: string | null
          employer_value?: number | null
          employment_income_id?: string | null
          employment_type?: string
          end_tax_year?: number | null
          escalation_rate?: number | null
          escalation_type?: string
          frequency?: string
          id?: string
          method: string
          owner_id?: string
          person_id: string
          start_tax_year?: number | null
          updated_at?: string
        }
        Update: {
          asset_id?: string | null
          case_id?: string
          charity_name?: string | null
          client_id?: string
          created_at?: string
          employee_amount_is_net?: boolean
          employee_basis?: string | null
          employee_value?: number | null
          employer_basis?: string | null
          employer_value?: number | null
          employment_income_id?: string | null
          employment_type?: string
          end_tax_year?: number | null
          escalation_rate?: number | null
          escalation_type?: string
          frequency?: string
          id?: string
          method?: string
          owner_id?: string
          person_id?: string
          start_tax_year?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contributions_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "contributions_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "contributions_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "contributions_employment_link"
            columns: ["employment_income_id", "employment_type"]
            isOneToOne: false
            referencedRelation: "incomes"
            referencedColumns: ["id", "income_type"]
          },
          {
            foreignKeyName: "contributions_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      db_pensions: {
        Row: {
          annual_pension: number
          case_id: string
          cetv: number | null
          cetv_as_at: string | null
          client_id: string
          commutation_factor: number | null
          created_at: string
          early_retirement_factor: number
          id: string
          in_payment: boolean
          increase_cap: number | null
          increase_rate: number | null
          increase_type: string
          late_retirement_factor: number
          normal_retirement_age: number
          owner_id: string
          pension_as_at: string
          person_id: string
          revaluation_cap: number | null
          revaluation_rate: number | null
          revaluation_type: string
          scheme_name: string
          start_age_months: number
          start_age_years: number | null
          survivor_rate: number | null
          tax_free_cash: string
          tax_free_cash_amount: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          annual_pension: number
          case_id: string
          cetv?: number | null
          cetv_as_at?: string | null
          client_id: string
          commutation_factor?: number | null
          created_at?: string
          early_retirement_factor?: number
          id?: string
          in_payment?: boolean
          increase_cap?: number | null
          increase_rate?: number | null
          increase_type?: string
          late_retirement_factor?: number
          normal_retirement_age: number
          owner_id?: string
          pension_as_at: string
          person_id: string
          revaluation_cap?: number | null
          revaluation_rate?: number | null
          revaluation_type?: string
          scheme_name: string
          start_age_months?: number
          start_age_years?: number | null
          survivor_rate?: number | null
          tax_free_cash?: string
          tax_free_cash_amount?: number | null
          updated_at?: string
        }
        Update: {
          annual_pension?: number
          case_id?: string
          cetv?: number | null
          cetv_as_at?: string | null
          client_id?: string
          commutation_factor?: number | null
          created_at?: string
          early_retirement_factor?: number
          id?: string
          in_payment?: boolean
          increase_cap?: number | null
          increase_rate?: number | null
          increase_type?: string
          late_retirement_factor?: number
          normal_retirement_age?: number
          owner_id?: string
          pension_as_at?: string
          person_id?: string
          revaluation_cap?: number | null
          revaluation_rate?: number | null
          revaluation_type?: string
          scheme_name?: string
          start_age_months?: number
          start_age_years?: number | null
          survivor_rate?: number | null
          tax_free_cash?: string
          tax_free_cash_amount?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "db_pensions_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "db_pensions_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "db_pensions_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      dc_pension_details: {
        Row: {
          asset_id: string
          case_id: string
          category: string
          created_at: string
          crystallised_value: number
          has_guaranteed_annuity_rate: boolean
          owner_id: string
          pension_type: string
          protected_pension_age: number | null
          tfc_rate: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          case_id: string
          category?: string
          created_at?: string
          crystallised_value?: number
          has_guaranteed_annuity_rate?: boolean
          owner_id?: string
          pension_type?: string
          protected_pension_age?: number | null
          tfc_rate?: number | null
          updated_at?: string
        }
        Update: {
          asset_id?: string
          case_id?: string
          category?: string
          created_at?: string
          crystallised_value?: number
          has_guaranteed_annuity_rate?: boolean
          owner_id?: string
          pension_type?: string
          protected_pension_age?: number | null
          tfc_rate?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dc_pension_details_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: true
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "dc_pension_details_asset_id_category_fkey"
            columns: ["asset_id", "category"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "category"]
          },
          {
            foreignKeyName: "dc_pension_details_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      employment_details: {
        Row: {
          bonus_amount: number
          created_at: string
          employment_basis: string
          income_id: string
          income_type: string
          is_director: boolean
          owner_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bonus_amount?: number
          created_at?: string
          employment_basis?: string
          income_id: string
          income_type?: string
          is_director?: boolean
          owner_id?: string
          updated_at?: string
        }
        Update: {
          bonus_amount?: number
          created_at?: string
          employment_basis?: string
          income_id?: string
          income_type?: string
          is_director?: boolean
          owner_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "employment_details_income_id_income_type_fkey"
            columns: ["income_id", "income_type"]
            isOneToOne: false
            referencedRelation: "incomes"
            referencedColumns: ["id", "income_type"]
          },
          {
            foreignKeyName: "employment_details_income_id_owner_id_fkey"
            columns: ["income_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "incomes"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      gift_details: {
        Row: {
          case_id: string
          client_id: string
          outgoing_id: string
          owner_id: string
          recipient_name: string | null
          recipient_person_id: string | null
          treatment: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          client_id: string
          outgoing_id: string
          owner_id?: string
          recipient_name?: string | null
          recipient_person_id?: string | null
          treatment: string
        }
        Update: {
          case_id?: string
          client_id?: string
          outgoing_id?: string
          owner_id?: string
          recipient_name?: string | null
          recipient_person_id?: string | null
          treatment?: string
        }
        Relationships: [
          {
            foreignKeyName: "gift_details_outgoing_id_case_id_fkey"
            columns: ["outgoing_id", "case_id"]
            isOneToOne: false
            referencedRelation: "outgoings"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "gift_details_outgoing_id_fkey"
            columns: ["outgoing_id"]
            isOneToOne: true
            referencedRelation: "outgoings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_details_recipient_person_id_client_id_fkey"
            columns: ["recipient_person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      incomes: {
        Row: {
          amount: number
          case_id: string
          certainty: string
          client_id: string
          created_at: string
          description: string | null
          end_at_retirement: boolean
          end_tax_year: number | null
          escalation_rate: number | null
          escalation_type: string
          frequency: string
          id: string
          income_type: string
          owner_id: string
          person_id: string | null
          start_tax_year: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          case_id: string
          certainty?: string
          client_id: string
          created_at?: string
          description?: string | null
          end_at_retirement?: boolean
          end_tax_year?: number | null
          escalation_rate?: number | null
          escalation_type: string
          frequency: string
          id?: string
          income_type: string
          owner_id?: string
          person_id?: string | null
          start_tax_year?: number | null
          updated_at?: string
        }
        Update: {
          amount?: number
          case_id?: string
          certainty?: string
          client_id?: string
          created_at?: string
          description?: string | null
          end_at_retirement?: boolean
          end_tax_year?: number | null
          escalation_rate?: number | null
          escalation_type?: string
          frequency?: string
          id?: string
          income_type?: string
          owner_id?: string
          person_id?: string | null
          start_tax_year?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "incomes_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "incomes_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "incomes_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      investment_details: {
        Row: {
          asset_id: string
          base_cost: number
          case_id: string
          category: string
          created_at: string
          income_treatment: string
          owner_id: string
          updated_at: string
          wrapper: string
          yield_rate: number
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          base_cost: number
          case_id: string
          category?: string
          created_at?: string
          income_treatment?: string
          owner_id?: string
          updated_at?: string
          wrapper?: string
          yield_rate?: number
        }
        Update: {
          asset_id?: string
          base_cost?: number
          case_id?: string
          category?: string
          created_at?: string
          income_treatment?: string
          owner_id?: string
          updated_at?: string
          wrapper?: string
          yield_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "investment_details_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: true
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "investment_details_asset_id_category_fkey"
            columns: ["asset_id", "category"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "category"]
          },
          {
            foreignKeyName: "investment_details_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      liabilities: {
        Row: {
          balance: number
          balance_as_at: string
          case_id: string
          category: string
          cleared_monthly: boolean
          client_id: string
          created_at: string
          erc_rate: number | null
          fixed_until: string | null
          id: string
          interest_only_part: number | null
          interest_rate: number
          monthly_payment: number | null
          name: string
          offset_asset_id: string | null
          overpay_yearly: number | null
          owner_id: string
          repayment_type: string | null
          reversion: string | null
          reversion_margin: number | null
          reversion_rate: number | null
          secured_on_asset_id: string | null
          term_end: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          balance: number
          balance_as_at: string
          case_id: string
          category: string
          cleared_monthly?: boolean
          client_id: string
          created_at?: string
          erc_rate?: number | null
          fixed_until?: string | null
          id?: string
          interest_only_part?: number | null
          interest_rate: number
          monthly_payment?: number | null
          name: string
          offset_asset_id?: string | null
          overpay_yearly?: number | null
          owner_id?: string
          repayment_type?: string | null
          reversion?: string | null
          reversion_margin?: number | null
          reversion_rate?: number | null
          secured_on_asset_id?: string | null
          term_end?: string | null
          updated_at?: string
        }
        Update: {
          balance?: number
          balance_as_at?: string
          case_id?: string
          category?: string
          cleared_monthly?: boolean
          client_id?: string
          created_at?: string
          erc_rate?: number | null
          fixed_until?: string | null
          id?: string
          interest_only_part?: number | null
          interest_rate?: number
          monthly_payment?: number | null
          name?: string
          offset_asset_id?: string | null
          overpay_yearly?: number | null
          owner_id?: string
          repayment_type?: string | null
          reversion?: string | null
          reversion_margin?: number | null
          reversion_rate?: number | null
          secured_on_asset_id?: string | null
          term_end?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "liabilities_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "liabilities_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "liabilities_offset_asset_id_case_id_fkey"
            columns: ["offset_asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "liabilities_secured_on_asset_id_case_id_fkey"
            columns: ["secured_on_asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
        ]
      }
      liability_ownership: {
        Row: {
          case_id: string
          client_id: string
          created_at: string
          liability_id: string
          owner_id: string
          person_id: string
          share: number
        }
        ComputedFields: never
        Insert: {
          case_id: string
          client_id: string
          created_at?: string
          liability_id: string
          owner_id?: string
          person_id: string
          share: number
        }
        Update: {
          case_id?: string
          client_id?: string
          created_at?: string
          liability_id?: string
          owner_id?: string
          person_id?: string
          share?: number
        }
        Relationships: [
          {
            foreignKeyName: "liability_ownership_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "liability_ownership_liability_id_case_id_fkey"
            columns: ["liability_id", "case_id"]
            isOneToOne: false
            referencedRelation: "liabilities"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "liability_ownership_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      other_asset_details: {
        Row: {
          asset_id: string
          base_cost: number | null
          business_relief: boolean
          case_id: string
          category: string
          created_at: string
          is_wasting: boolean
          owner_id: string
          project_value: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          base_cost?: number | null
          business_relief?: boolean
          case_id: string
          category: string
          created_at?: string
          is_wasting?: boolean
          owner_id?: string
          project_value?: boolean
          updated_at?: string
        }
        Update: {
          asset_id?: string
          base_cost?: number | null
          business_relief?: boolean
          case_id?: string
          category?: string
          created_at?: string
          is_wasting?: boolean
          owner_id?: string
          project_value?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "other_asset_details_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "other_asset_details_asset_id_category_fkey"
            columns: ["asset_id", "category"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "category"]
          },
          {
            foreignKeyName: "other_asset_details_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      outgoing_shares: {
        Row: {
          case_id: string
          client_id: string
          outgoing_id: string
          owner_id: string
          person_id: string
          share: number
        }
        ComputedFields: never
        Insert: {
          case_id: string
          client_id: string
          outgoing_id: string
          owner_id?: string
          person_id: string
          share: number
        }
        Update: {
          case_id?: string
          client_id?: string
          outgoing_id?: string
          owner_id?: string
          person_id?: string
          share?: number
        }
        Relationships: [
          {
            foreignKeyName: "outgoing_shares_outgoing_id_case_id_fkey"
            columns: ["outgoing_id", "case_id"]
            isOneToOne: false
            referencedRelation: "outgoings"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "outgoing_shares_outgoing_id_fkey"
            columns: ["outgoing_id"]
            isOneToOne: false
            referencedRelation: "outgoings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outgoing_shares_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      outgoing_steps: {
        Row: {
          amount: number
          case_id: string
          client_id: string
          from_age: number | null
          from_kind: string
          from_tax_year: number | null
          id: string
          outgoing_id: string
          owner_id: string
          person_id: string | null
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          amount: number
          case_id: string
          client_id: string
          from_age?: number | null
          from_kind: string
          from_tax_year?: number | null
          id?: string
          outgoing_id: string
          owner_id?: string
          person_id?: string | null
          sort_order?: number
        }
        Update: {
          amount?: number
          case_id?: string
          client_id?: string
          from_age?: number | null
          from_kind?: string
          from_tax_year?: number | null
          id?: string
          outgoing_id?: string
          owner_id?: string
          person_id?: string | null
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "outgoing_steps_outgoing_id_case_id_fkey"
            columns: ["outgoing_id", "case_id"]
            isOneToOne: false
            referencedRelation: "outgoings"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "outgoing_steps_outgoing_id_fkey"
            columns: ["outgoing_id"]
            isOneToOne: false
            referencedRelation: "outgoings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outgoing_steps_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      outgoings: {
        Row: {
          amount: number
          case_id: string
          category: string
          client_id: string
          created_at: string
          description: string
          end_age: number | null
          end_age_person_id: string | null
          end_kind: string
          end_tax_year: number | null
          escalation_rate: number | null
          escalation_type: string
          every_years: number | null
          frequency: string
          id: string
          is_essential: boolean
          kind: string
          owner_id: string
          start_age: number | null
          start_age_person_id: string | null
          start_kind: string
          start_tax_year: number | null
          survivor_share: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          case_id: string
          category: string
          client_id: string
          created_at?: string
          description: string
          end_age?: number | null
          end_age_person_id?: string | null
          end_kind?: string
          end_tax_year?: number | null
          escalation_rate?: number | null
          escalation_type?: string
          every_years?: number | null
          frequency: string
          id?: string
          is_essential?: boolean
          kind: string
          owner_id?: string
          start_age?: number | null
          start_age_person_id?: string | null
          start_kind?: string
          start_tax_year?: number | null
          survivor_share?: number | null
          updated_at?: string
        }
        Update: {
          amount?: number
          case_id?: string
          category?: string
          client_id?: string
          created_at?: string
          description?: string
          end_age?: number | null
          end_age_person_id?: string | null
          end_kind?: string
          end_tax_year?: number | null
          escalation_rate?: number | null
          escalation_type?: string
          every_years?: number | null
          frequency?: string
          id?: string
          is_essential?: boolean
          kind?: string
          owner_id?: string
          start_age?: number | null
          start_age_person_id?: string | null
          start_kind?: string
          start_tax_year?: number | null
          survivor_share?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outgoings_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "outgoings_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "outgoings_end_age_person_id_client_id_fkey"
            columns: ["end_age_person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "outgoings_start_age_person_id_client_id_fkey"
            columns: ["start_age_person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      people: {
        Row: {
          archived_at: string | null
          client_id: string
          created_at: string
          date_of_birth: string | null
          date_of_death: string | null
          first_name: string
          id: string
          is_client: boolean
          last_name: string | null
          notes: string | null
          owner_id: string
          sex: string | null
          tax_residency: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          client_id: string
          created_at?: string
          date_of_birth?: string | null
          date_of_death?: string | null
          first_name: string
          id?: string
          is_client?: boolean
          last_name?: string | null
          notes?: string | null
          owner_id?: string
          sex?: string | null
          tax_residency?: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          client_id?: string
          created_at?: string
          date_of_birth?: string | null
          date_of_death?: string | null
          first_name?: string
          id?: string
          is_client?: boolean
          last_name?: string | null
          notes?: string | null
          owner_id?: string
          sex?: string | null
          tax_residency?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "people_client_id_owner_id_fkey"
            columns: ["client_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      policy_lives: {
        Row: {
          case_id: string
          client_id: string
          created_at: string
          owner_id: string
          person_id: string
          policy_id: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          client_id: string
          created_at?: string
          owner_id?: string
          person_id: string
          policy_id: string
        }
        Update: {
          case_id?: string
          client_id?: string
          created_at?: string
          owner_id?: string
          person_id?: string
          policy_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "policy_lives_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "policy_lives_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "policy_lives_policy_id_case_id_fkey"
            columns: ["policy_id", "case_id"]
            isOneToOne: false
            referencedRelation: "protection_policies"
            referencedColumns: ["id", "case_id"]
          },
        ]
      }
      property_details: {
        Row: {
          asset_id: string
          capital_improvements: number | null
          case_id: string
          category: string
          created_at: string
          joint_tenancy: boolean
          owner_id: string
          property_use: string
          purchase_costs: number | null
          purchase_date: string | null
          purchase_price: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          capital_improvements?: number | null
          case_id: string
          category?: string
          created_at?: string
          joint_tenancy?: boolean
          owner_id?: string
          property_use: string
          purchase_costs?: number | null
          purchase_date?: string | null
          purchase_price?: number | null
          updated_at?: string
        }
        Update: {
          asset_id?: string
          capital_improvements?: number | null
          case_id?: string
          category?: string
          created_at?: string
          joint_tenancy?: boolean
          owner_id?: string
          property_use?: string
          purchase_costs?: number | null
          purchase_date?: string | null
          purchase_price?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_details_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: true
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "property_details_asset_id_category_fkey"
            columns: ["asset_id", "category"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "category"]
          },
          {
            foreignKeyName: "property_details_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      property_residence_periods: {
        Row: {
          asset_id: string
          case_id: string
          created_at: string
          from_date: string
          id: string
          owner_id: string
          to_date: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          case_id: string
          created_at?: string
          from_date: string
          id?: string
          owner_id?: string
          to_date?: string | null
          updated_at?: string
        }
        Update: {
          asset_id?: string
          case_id?: string
          created_at?: string
          from_date?: string
          id?: string
          owner_id?: string
          to_date?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "property_residence_periods_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "property_details"
            referencedColumns: ["asset_id", "case_id"]
          },
          {
            foreignKeyName: "property_residence_periods_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      protection_policies: {
        Row: {
          basis: string
          benefit_amount: number | null
          benefit_increase: string | null
          benefit_increase_rate: number | null
          benefit_period: string | null
          case_id: string
          children_cover: boolean | null
          client_id: string
          cover_amount: number | null
          cover_fall_rate: number | null
          cover_falls_with: string | null
          cover_shape: string | null
          created_at: string
          employment_income_id: string | null
          end_age: number | null
          end_date: string | null
          falls_with_liability_id: string | null
          id: string
          in_trust: boolean | null
          life_kind: string | null
          own_occupation: boolean | null
          owner_id: string
          payout_to: string | null
          policy_type: string
          premium_amount: number | null
          premium_basis: string
          premium_frequency: string
          premium_paid_by: string
          salary_multiple: number | null
          start_date: string | null
          updated_at: string
          waiting_weeks: number | null
        }
        ComputedFields: never
        Insert: {
          basis: string
          benefit_amount?: number | null
          benefit_increase?: string | null
          benefit_increase_rate?: number | null
          benefit_period?: string | null
          case_id: string
          children_cover?: boolean | null
          client_id: string
          cover_amount?: number | null
          cover_fall_rate?: number | null
          cover_falls_with?: string | null
          cover_shape?: string | null
          created_at?: string
          employment_income_id?: string | null
          end_age?: number | null
          end_date?: string | null
          falls_with_liability_id?: string | null
          id?: string
          in_trust?: boolean | null
          life_kind?: string | null
          own_occupation?: boolean | null
          owner_id?: string
          payout_to?: string | null
          policy_type: string
          premium_amount?: number | null
          premium_basis: string
          premium_frequency: string
          premium_paid_by?: string
          salary_multiple?: number | null
          start_date?: string | null
          updated_at?: string
          waiting_weeks?: number | null
        }
        Update: {
          basis?: string
          benefit_amount?: number | null
          benefit_increase?: string | null
          benefit_increase_rate?: number | null
          benefit_period?: string | null
          case_id?: string
          children_cover?: boolean | null
          client_id?: string
          cover_amount?: number | null
          cover_fall_rate?: number | null
          cover_falls_with?: string | null
          cover_shape?: string | null
          created_at?: string
          employment_income_id?: string | null
          end_age?: number | null
          end_date?: string | null
          falls_with_liability_id?: string | null
          id?: string
          in_trust?: boolean | null
          life_kind?: string | null
          own_occupation?: boolean | null
          owner_id?: string
          payout_to?: string | null
          policy_type?: string
          premium_amount?: number | null
          premium_basis?: string
          premium_frequency?: string
          premium_paid_by?: string
          salary_multiple?: number | null
          start_date?: string | null
          updated_at?: string
          waiting_weeks?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "protection_policies_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "protection_policies_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "protection_policies_employment_income_id_case_id_fkey"
            columns: ["employment_income_id", "case_id"]
            isOneToOne: false
            referencedRelation: "incomes"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "protection_policies_falls_with_liability_id_case_id_fkey"
            columns: ["falls_with_liability_id", "case_id"]
            isOneToOne: false
            referencedRelation: "liabilities"
            referencedColumns: ["id", "case_id"]
          },
        ]
      }
      relationships: {
        Row: {
          client_id: string
          created_at: string
          end_date: string | null
          id: string
          notes: string | null
          owner_id: string
          person_id: string
          related_person_id: string
          relationship_type: string
          start_date: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          created_at?: string
          end_date?: string | null
          id?: string
          notes?: string | null
          owner_id?: string
          person_id: string
          related_person_id: string
          relationship_type: string
          start_date?: string | null
          updated_at?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          end_date?: string | null
          id?: string
          notes?: string | null
          owner_id?: string
          person_id?: string
          related_person_id?: string
          relationship_type?: string
          start_date?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "relationships_client_id_owner_id_fkey"
            columns: ["client_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "relationships_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "relationships_related_person_id_client_id_fkey"
            columns: ["related_person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      rental_details: {
        Row: {
          annual_expenses: number
          case_id: string
          created_at: string
          gross_yield: number | null
          income_id: string
          income_type: string
          owner_id: string
          property_asset_id: string
          property_category: string
          rent_a_room: boolean
          updated_at: string
          void_months: number | null
        }
        ComputedFields: never
        Insert: {
          annual_expenses?: number
          case_id: string
          created_at?: string
          gross_yield?: number | null
          income_id: string
          income_type?: string
          owner_id?: string
          property_asset_id: string
          property_category?: string
          rent_a_room?: boolean
          updated_at?: string
          void_months?: number | null
        }
        Update: {
          annual_expenses?: number
          case_id?: string
          created_at?: string
          gross_yield?: number | null
          income_id?: string
          income_type?: string
          owner_id?: string
          property_asset_id?: string
          property_category?: string
          rent_a_room?: boolean
          updated_at?: string
          void_months?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "rental_details_income_id_case_id_fkey"
            columns: ["income_id", "case_id"]
            isOneToOne: false
            referencedRelation: "incomes"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "rental_details_income_id_income_type_fkey"
            columns: ["income_id", "income_type"]
            isOneToOne: false
            referencedRelation: "incomes"
            referencedColumns: ["id", "income_type"]
          },
          {
            foreignKeyName: "rental_details_income_id_owner_id_fkey"
            columns: ["income_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "incomes"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "rental_details_property_asset_id_case_id_fkey"
            columns: ["property_asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "rental_details_property_asset_id_property_category_fkey"
            columns: ["property_asset_id", "property_category"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "category"]
          },
        ]
      }
      scenario_events: {
        Row: {
          asset_id: string | null
          bond_id: string | null
          case_id: string
          created_at: string
          db_pension_id: string | null
          dc_pension_id: string | null
          event_type: string
          id: string
          investment_id: string | null
          liability_id: string | null
          outgoing_id: string | null
          owner_id: string
          params: NonNullable<Json>
          person_id: string | null
          policy_id: string | null
          property_id: string | null
          scenario_id: string
          sort_order: number
          state_pension_id: string | null
          target_asset_id: string | null
          trigger_kind: string | null
          trigger_value: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          bond_id?: string | null
          case_id: string
          created_at?: string
          db_pension_id?: string | null
          dc_pension_id?: string | null
          event_type: string
          id?: string
          investment_id?: string | null
          liability_id?: string | null
          outgoing_id?: string | null
          owner_id?: string
          params?: NonNullable<Json>
          person_id?: string | null
          policy_id?: string | null
          property_id?: string | null
          scenario_id: string
          sort_order?: number
          state_pension_id?: string | null
          target_asset_id?: string | null
          trigger_kind?: string | null
          trigger_value?: number | null
          updated_at?: string
        }
        Update: {
          asset_id?: string | null
          bond_id?: string | null
          case_id?: string
          created_at?: string
          db_pension_id?: string | null
          dc_pension_id?: string | null
          event_type?: string
          id?: string
          investment_id?: string | null
          liability_id?: string | null
          outgoing_id?: string | null
          owner_id?: string
          params?: NonNullable<Json>
          person_id?: string | null
          policy_id?: string | null
          property_id?: string | null
          scenario_id?: string
          sort_order?: number
          state_pension_id?: string | null
          target_asset_id?: string | null
          trigger_kind?: string | null
          trigger_value?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scenario_events_asset_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_bond_fkey"
            columns: ["bond_id", "case_id"]
            isOneToOne: false
            referencedRelation: "bond_details"
            referencedColumns: ["asset_id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "scenario_events_db_pension_id_case_id_fkey"
            columns: ["db_pension_id", "case_id"]
            isOneToOne: false
            referencedRelation: "db_pensions"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_dc_pension_fkey"
            columns: ["dc_pension_id", "case_id"]
            isOneToOne: false
            referencedRelation: "dc_pension_details"
            referencedColumns: ["asset_id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_investment_fkey"
            columns: ["investment_id", "case_id"]
            isOneToOne: false
            referencedRelation: "investment_details"
            referencedColumns: ["asset_id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_liability_fkey"
            columns: ["liability_id", "case_id"]
            isOneToOne: false
            referencedRelation: "liabilities"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_outgoing_fkey"
            columns: ["outgoing_id", "case_id"]
            isOneToOne: false
            referencedRelation: "outgoings"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_person_id_fkey"
            columns: ["person_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scenario_events_policy_fkey"
            columns: ["policy_id", "case_id"]
            isOneToOne: false
            referencedRelation: "protection_policies"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_property_fkey"
            columns: ["property_id", "case_id"]
            isOneToOne: false
            referencedRelation: "property_details"
            referencedColumns: ["asset_id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_scenario_id_case_id_fkey"
            columns: ["scenario_id", "case_id"]
            isOneToOne: false
            referencedRelation: "scenarios"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_state_pension_id_case_id_fkey"
            columns: ["state_pension_id", "case_id"]
            isOneToOne: false
            referencedRelation: "state_pensions"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "scenario_events_target_asset_fkey"
            columns: ["target_asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
        ]
      }
      scenario_funding_order: {
        Row: {
          asset_id: string
          case_id: string
          created_at: string
          draw_limit: string
          owner_id: string
          position: number
          scenario_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          case_id: string
          created_at?: string
          draw_limit?: string
          owner_id?: string
          position: number
          scenario_id: string
          updated_at?: string
        }
        Update: {
          asset_id?: string
          case_id?: string
          created_at?: string
          draw_limit?: string
          owner_id?: string
          position?: number
          scenario_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scenario_funding_order_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "scenario_funding_order_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "scenario_funding_order_scenario_id_case_id_fkey"
            columns: ["scenario_id", "case_id"]
            isOneToOne: false
            referencedRelation: "scenarios"
            referencedColumns: ["id", "case_id"]
          },
        ]
      }
      scenario_funding_plans: {
        Row: {
          asset_id: string
          case_id: string
          created_at: string
          excluded: boolean
          keep_at_least: number | null
          owner_id: string
          put_back: boolean
          scenario_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          case_id: string
          created_at?: string
          excluded?: boolean
          keep_at_least?: number | null
          owner_id?: string
          put_back?: boolean
          scenario_id: string
          updated_at?: string
        }
        Update: {
          asset_id?: string
          case_id?: string
          created_at?: string
          excluded?: boolean
          keep_at_least?: number | null
          owner_id?: string
          put_back?: boolean
          scenario_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scenario_funding_plans_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "case_id"]
          },
          {
            foreignKeyName: "scenario_funding_plans_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "scenario_funding_plans_scenario_id_case_id_fkey"
            columns: ["scenario_id", "case_id"]
            isOneToOne: false
            referencedRelation: "scenarios"
            referencedColumns: ["id", "case_id"]
          },
        ]
      }
      scenario_retirement_ages: {
        Row: {
          case_id: string
          client_id: string
          created_at: string
          owner_id: string
          person_id: string
          retirement_age: number
          scenario_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          client_id: string
          created_at?: string
          owner_id?: string
          person_id: string
          retirement_age: number
          scenario_id: string
          updated_at?: string
        }
        Update: {
          case_id?: string
          client_id?: string
          created_at?: string
          owner_id?: string
          person_id?: string
          retirement_age?: number
          scenario_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scenario_retirement_ages_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "scenario_retirement_ages_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "scenario_retirement_ages_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "scenario_retirement_ages_scenario_id_case_id_fkey"
            columns: ["scenario_id", "case_id"]
            isOneToOne: false
            referencedRelation: "scenarios"
            referencedColumns: ["id", "case_id"]
          },
        ]
      }
      scenarios: {
        Row: {
          archived_at: string | null
          case_id: string
          cloned_from_scenario_id: string | null
          created_at: string
          description: string | null
          id: string
          is_base: boolean
          name: string
          owner_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          case_id: string
          cloned_from_scenario_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_base?: boolean
          name: string
          owner_id?: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          case_id?: string
          cloned_from_scenario_id?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_base?: boolean
          name?: string
          owner_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scenarios_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "scenarios_cloned_from_scenario_id_owner_id_fkey"
            columns: ["cloned_from_scenario_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "scenarios"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      self_employment_details: {
        Row: {
          created_at: string
          income_id: string
          income_type: string
          owner_id: string
          updated_at: string
          uses_trading_allowance: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          income_id: string
          income_type?: string
          owner_id?: string
          updated_at?: string
          uses_trading_allowance?: boolean
        }
        Update: {
          created_at?: string
          income_id?: string
          income_type?: string
          owner_id?: string
          updated_at?: string
          uses_trading_allowance?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "self_employment_details_income_id_income_type_fkey"
            columns: ["income_id", "income_type"]
            isOneToOne: false
            referencedRelation: "incomes"
            referencedColumns: ["id", "income_type"]
          },
          {
            foreignKeyName: "self_employment_details_income_id_owner_id_fkey"
            columns: ["income_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "incomes"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      state_pensions: {
        Row: {
          additional_weekly: number | null
          basic_weekly: number | null
          case_id: string
          client_id: string
          continue_accruing: boolean
          created_at: string
          deferral_years: number
          forecast_weekly: number | null
          id: string
          owner_id: string
          person_id: string
          qualifying_years: number | null
          qualifying_years_as_at: string | null
          updated_at: string
          weekly_as_at: string | null
        }
        ComputedFields: never
        Insert: {
          additional_weekly?: number | null
          basic_weekly?: number | null
          case_id: string
          client_id: string
          continue_accruing?: boolean
          created_at?: string
          deferral_years?: number
          forecast_weekly?: number | null
          id?: string
          owner_id?: string
          person_id: string
          qualifying_years?: number | null
          qualifying_years_as_at?: string | null
          updated_at?: string
          weekly_as_at?: string | null
        }
        Update: {
          additional_weekly?: number | null
          basic_weekly?: number | null
          case_id?: string
          client_id?: string
          continue_accruing?: boolean
          created_at?: string
          deferral_years?: number
          forecast_weekly?: number | null
          id?: string
          owner_id?: string
          person_id?: string
          qualifying_years?: number | null
          qualifying_years_as_at?: string | null
          updated_at?: string
          weekly_as_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "state_pensions_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "state_pensions_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "state_pensions_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      student_loans: {
        Row: {
          balance: number
          balance_as_at: string
          case_id: string
          client_id: string
          created_at: string
          first_loan_before_cutoff: boolean
          first_repayment_tax_year: number
          id: string
          owner_id: string
          person_id: string
          plan: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          balance: number
          balance_as_at: string
          case_id: string
          client_id: string
          created_at?: string
          first_loan_before_cutoff?: boolean
          first_repayment_tax_year: number
          id?: string
          owner_id?: string
          person_id: string
          plan: string
          updated_at?: string
        }
        Update: {
          balance?: number
          balance_as_at?: string
          case_id?: string
          client_id?: string
          created_at?: string
          first_loan_before_cutoff?: boolean
          first_repayment_tax_year?: number
          id?: string
          owner_id?: string
          person_id?: string
          plan?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_loans_case_id_client_id_fkey"
            columns: ["case_id", "client_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "client_id"]
          },
          {
            foreignKeyName: "student_loans_case_id_owner_id_fkey"
            columns: ["case_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id", "owner_id"]
          },
          {
            foreignKeyName: "student_loans_person_id_client_id_fkey"
            columns: ["person_id", "client_id"]
            isOneToOne: false
            referencedRelation: "people"
            referencedColumns: ["id", "client_id"]
          },
        ]
      }
      subscription_lots: {
        Row: {
          amount: number
          asset_id: string
          case_id: string
          claim_tax_year: number | null
          created_at: string
          id: string
          owner_id: string
          relief_amount: number | null
          relief_rate: number | null
          subscription_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          asset_id: string
          case_id: string
          claim_tax_year?: number | null
          created_at?: string
          id?: string
          owner_id?: string
          relief_amount?: number | null
          relief_rate?: number | null
          subscription_date: string
          updated_at?: string
        }
        Update: {
          amount?: number
          asset_id?: string
          case_id?: string
          claim_tax_year?: number | null
          created_at?: string
          id?: string
          owner_id?: string
          relief_amount?: number | null
          relief_rate?: number | null
          subscription_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_lots_asset_id_case_id_fkey"
            columns: ["asset_id", "case_id"]
            isOneToOne: false
            referencedRelation: "investment_details"
            referencedColumns: ["asset_id", "case_id"]
          },
          {
            foreignKeyName: "subscription_lots_asset_id_owner_id_fkey"
            columns: ["asset_id", "owner_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id", "owner_id"]
          },
        ]
      }
      view_preferences: {
        Row: {
          owner_id: string
          updated_at: string
          view: string
          view_key: string
        }
        ComputedFields: never
        Insert: {
          owner_id?: string
          updated_at?: string
          view: string
          view_key: string
        }
        Update: {
          owner_id?: string
          updated_at?: string
          view?: string
          view_key?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _paint_assumption_override: {
        Args: {
          p_case_id: string
          p_from: number
          p_key: string
          p_note: string
          p_rules: boolean
          p_scenario_id: string
          p_scope: string
          p_set: boolean
          p_to: number
          p_uprate_by: string
          p_value: number
        }
        Returns: undefined
      }
      clear_assumption_override: {
        Args: {
          p_case_id: string
          p_from: number
          p_key: string
          p_rules?: boolean
          p_scenario_id: string
          p_scope: string
          p_to: number
        }
        Returns: undefined
      }
      clone_case: {
        Args: {
          p_name: string
          p_source_case_id: string
          p_start_tax_year: number
          p_valuation_date: string
        }
        Returns: {
          archived_at: string | null
          client_id: string
          cloned_from_case_id: string | null
          created_at: string
          id: string
          name: string
          notes: string | null
          owner_id: string
          start_tax_year: number
          status: string
          updated_at: string
          valuation_date: string
        }
        SetofOptions: {
          from: "*"
          to: "cases"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_case: {
        Args: {
          p_base_scenario_name?: string
          p_client_id: string
          p_name: string
          p_notes?: string
          p_start_tax_year: number
          p_valuation_date: string
        }
        Returns: {
          archived_at: string | null
          client_id: string
          cloned_from_case_id: string | null
          created_at: string
          id: string
          name: string
          notes: string | null
          owner_id: string
          start_tax_year: number
          status: string
          updated_at: string
          valuation_date: string
        }
        SetofOptions: {
          from: "*"
          to: "cases"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      duplicate_scenario: {
        Args: { p_name: string; p_source_scenario_id: string }
        Returns: {
          archived_at: string | null
          case_id: string
          cloned_from_scenario_id: string | null
          created_at: string
          description: string | null
          id: string
          is_base: boolean
          name: string
          owner_id: string
          sort_order: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "scenarios"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mark_client_opened: {
        Args: { p_client_id: string }
        Returns: {
          client_id: string
          last_opened_at: string
          owner_id: string
        }
        SetofOptions: {
          from: "*"
          to: "client_opens"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_bond: {
        Args: {
          p_asset: Json
          p_details: Json
          p_id: string
          p_owners: Json
          p_premiums: Json
        }
        Returns: {
          annual_charge: number | null
          asset_type: string
          case_id: string
          category: string
          client_id: string
          created_at: string
          current_value: number
          growth_rate: number | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          risk_level: number | null
          scenario_id: string | null
          updated_at: string
          value_as_at: string
        }
        SetofOptions: {
          from: "*"
          to: "assets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_cash_account: {
        Args: { p_asset: Json; p_details: Json; p_id: string; p_owners: Json }
        Returns: {
          annual_charge: number | null
          asset_type: string
          case_id: string
          category: string
          client_id: string
          created_at: string
          current_value: number
          growth_rate: number | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          risk_level: number | null
          scenario_id: string | null
          updated_at: string
          value_as_at: string
        }
        SetofOptions: {
          from: "*"
          to: "assets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_dc_pension: {
        Args: {
          p_asset: Json
          p_details: Json
          p_id: string
          p_person_id: string
        }
        Returns: {
          annual_charge: number | null
          asset_type: string
          case_id: string
          category: string
          client_id: string
          created_at: string
          current_value: number
          growth_rate: number | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          risk_level: number | null
          scenario_id: string | null
          updated_at: string
          value_as_at: string
        }
        SetofOptions: {
          from: "*"
          to: "assets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_income: {
        Args: { p_details?: Json; p_id: string; p_income: Json }
        Returns: {
          amount: number
          case_id: string
          certainty: string
          client_id: string
          created_at: string
          description: string | null
          end_at_retirement: boolean
          end_tax_year: number | null
          escalation_rate: number | null
          escalation_type: string
          frequency: string
          id: string
          income_type: string
          owner_id: string
          person_id: string | null
          start_tax_year: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "incomes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_investment: {
        Args: { p_asset: Json; p_details: Json; p_id: string; p_owners: Json }
        Returns: {
          annual_charge: number | null
          asset_type: string
          case_id: string
          category: string
          client_id: string
          created_at: string
          current_value: number
          growth_rate: number | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          risk_level: number | null
          scenario_id: string | null
          updated_at: string
          value_as_at: string
        }
        SetofOptions: {
          from: "*"
          to: "assets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_liability: {
        Args: { p_id: string; p_liability: Json; p_owners: Json }
        Returns: {
          balance: number
          balance_as_at: string
          case_id: string
          category: string
          cleared_monthly: boolean
          client_id: string
          created_at: string
          erc_rate: number | null
          fixed_until: string | null
          id: string
          interest_only_part: number | null
          interest_rate: number
          monthly_payment: number | null
          name: string
          offset_asset_id: string | null
          overpay_yearly: number | null
          owner_id: string
          repayment_type: string | null
          reversion: string | null
          reversion_margin: number | null
          reversion_rate: number | null
          secured_on_asset_id: string | null
          term_end: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "liabilities"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_other_asset: {
        Args: { p_asset: Json; p_details: Json; p_id: string; p_owners: Json }
        Returns: {
          annual_charge: number | null
          asset_type: string
          case_id: string
          category: string
          client_id: string
          created_at: string
          current_value: number
          growth_rate: number | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          risk_level: number | null
          scenario_id: string | null
          updated_at: string
          value_as_at: string
        }
        SetofOptions: {
          from: "*"
          to: "assets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_outgoing: {
        Args: {
          p_gift: Json
          p_id: string
          p_outgoing: Json
          p_person_id: string
          p_steps: Json
        }
        Returns: {
          amount: number
          case_id: string
          category: string
          client_id: string
          created_at: string
          description: string
          end_age: number | null
          end_age_person_id: string | null
          end_kind: string
          end_tax_year: number | null
          escalation_rate: number | null
          escalation_type: string
          every_years: number | null
          frequency: string
          id: string
          is_essential: boolean
          kind: string
          owner_id: string
          start_age: number | null
          start_age_person_id: string | null
          start_kind: string
          start_tax_year: number | null
          survivor_share: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "outgoings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_property: {
        Args: {
          p_asset: Json
          p_details: Json
          p_id: string
          p_owners: Json
          p_periods?: Json
        }
        Returns: {
          annual_charge: number | null
          asset_type: string
          case_id: string
          category: string
          client_id: string
          created_at: string
          current_value: number
          growth_rate: number | null
          id: string
          name: string
          notes: string | null
          owner_id: string
          risk_level: number | null
          scenario_id: string | null
          updated_at: string
          value_as_at: string
        }
        SetofOptions: {
          from: "*"
          to: "assets"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_protection_policy: {
        Args: { p_id: string; p_lives: Json; p_policy: Json }
        Returns: {
          basis: string
          benefit_amount: number | null
          benefit_increase: string | null
          benefit_increase_rate: number | null
          benefit_period: string | null
          case_id: string
          children_cover: boolean | null
          client_id: string
          cover_amount: number | null
          cover_fall_rate: number | null
          cover_falls_with: string | null
          cover_shape: string | null
          created_at: string
          employment_income_id: string | null
          end_age: number | null
          end_date: string | null
          falls_with_liability_id: string | null
          id: string
          in_trust: boolean | null
          life_kind: string | null
          own_occupation: boolean | null
          owner_id: string
          payout_to: string | null
          policy_type: string
          premium_amount: number | null
          premium_basis: string
          premium_frequency: string
          premium_paid_by: string
          salary_multiple: number | null
          start_date: string | null
          updated_at: string
          waiting_weeks: number | null
        }
        SetofOptions: {
          from: "*"
          to: "protection_policies"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_scenario_funding: {
        Args: { p_order: Json; p_plans: Json; p_scenario_id: string }
        Returns: undefined
      }
      set_assumption_override: {
        Args: {
          p_case_id: string
          p_from: number
          p_key: string
          p_note?: string
          p_scenario_id: string
          p_scope: string
          p_to: number
          p_uprate_by?: string
          p_value: number
        }
        Returns: undefined
      }
      set_base_scenario: {
        Args: { p_scenario_id: string }
        Returns: {
          archived_at: string | null
          case_id: string
          cloned_from_scenario_id: string | null
          created_at: string
          description: string | null
          id: string
          is_base: boolean
          name: string
          owner_id: string
          sort_order: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "scenarios"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_retirement_age: {
        Args: { p_age: number; p_person_id: string; p_scenario_id: string }
        Returns: undefined
      }
      set_view_preference: {
        Args: { p_view: string; p_view_key: string }
        Returns: {
          owner_id: string
          updated_at: string
          view: string
          view_key: string
        }
        SetofOptions: {
          from: "*"
          to: "view_preferences"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
