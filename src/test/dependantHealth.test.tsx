import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MedicalAidSection } from "@/components/patient/MedicalAidDetails";
import { MedicalInformationFields, emptyMedicalInformation } from "@/components/patient/MedicalInfo";
import FamilyMembers from "@/components/patient/FamilyMembers";

const state = vi.hoisted(() => ({ writes: [] as any[], invoke: vi.fn(), rpc: vi.fn(), toast: vi.fn(), dependents: [] as any[] }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  functions: { invoke: state.invoke }, rpc: state.rpc,
  from: (table: string) => {
    let payload: any;
    const result = () => {
      if (payload) state.writes.push({ table, ...payload });
      const data = table === "dependents" ? state.dependents : table === "profiles" ? { full_name: "Guardian Name", phone: "+27820000000" } : [];
      return { data, error: null };
    };
    const q: any = { select: () => q, eq: () => q, is: () => q, order: () => q,
      insert: (p: any) => { payload=p; return q; }, update: (p: any) => { payload=p; return q; },
      single: () => Promise.resolve({ data: { id: "saved" }, error: null }),
      maybeSingle: () => Promise.resolve(result()), then: (resolve: any) => Promise.resolve(result()).then(resolve) };
    // single must record writes too
    q.single = () => { result(); return Promise.resolve({ data: { id: "saved" }, error: null }); };
    return q;
  },
} }));

beforeEach(() => { cleanup(); state.writes=[]; state.dependents=[]; state.invoke.mockReset(); state.rpc.mockReset().mockResolvedValue({data:null,error:null}); state.toast.mockReset(); });

describe("dependant health fields", () => {
  it("shares allergy, condition and medication chips plus blood type and BMI inputs", () => {
    function Editor() { const [info,setInfo]=useState(emptyMedicalInformation()); return <MedicalInformationFields info={info} setInfo={setInfo} />; }
    render(<Editor />);
    fireEvent.click(screen.getByText("+ Penicillin", {exact:true}));
    fireEvent.click(screen.getByText("+ Asthma", {exact:true}));
    fireEvent.click(screen.getByText("+ Metformin", {exact:true}));
    expect(screen.getByLabelText("Allergies")).toHaveValue("Penicillin");
    expect(screen.getByLabelText("Chronic Conditions")).toHaveValue("Asthma");
    expect(screen.getByLabelText("Current Medications")).toHaveValue("Metformin");
    expect(screen.getByLabelText("Blood Type")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Height (cm)"),{ target:{value:"170"} });
    fireEvent.change(screen.getByLabelText("Weight (kg)"),{ target:{value:"70"} });
    expect(screen.getByText("24.2")).toBeInTheDocument();
  });
  it("defaults emergency contacts to the guardian and lets them be changed", async () => {
    render(<FamilyMembers user={{id:"guardian"} as any} />);
    fireEvent.click(await screen.findByRole("button",{name:"Add Dependent"}));
    expect(screen.getByLabelText("Emergency Contact Name")).toHaveValue("Guardian Name");
    expect(screen.getByLabelText("Emergency Contact Phone")).toHaveValue("+27820000000");
    fireEvent.change(screen.getByLabelText("Emergency Contact Name"),{target:{value:"Aunt"}});
    expect(screen.getByLabelText("Emergency Contact Name")).toHaveValue("Aunt");
  });
  it("shows the adulthood prompt without calling the email invitation service", async () => {
    state.dependents=[{id:"adult",guardian_id:"guardian",date_of_birth:"2000-01-01",full_name:"Adult Child",relationship:"Child",invitation_status:"none",linked_user_id:null,allow_login:false}];
    render(<FamilyMembers user={{id:"guardian"} as any} />);
    expect(await screen.findByText("Adult Child is now 18 or older")).toBeInTheDocument();
    expect(screen.getByText(/no invitation has been sent/)).toBeInTheDocument();
    expect(state.invoke).not.toHaveBeenCalled();
  });
});

describe("same-scheme dependant form", () => {
  const props={title:"Child",patientId:"guardian",dependentId:"child",schemes:["Discovery Health"],onSaved:vi.fn(),
    mainRow:{scheme_name:"Discovery Health",plan:"Classic Saver",membership_number:"123",is_main_member:true},
    member:{full_name:"Guardian Name",id_number:"8001015009087",date_of_birth:"1980-01-01"}};
  it("defaults on and saves copied scheme details with only the dependant code and consent", async () => {
    render(<MedicalAidSection {...props} />);
    expect(screen.getByRole("checkbox",{name:"Same scheme as main member"})).toBeChecked();
    expect(screen.queryByLabelText("Membership number *")).toBeNull();
    fireEvent.change(screen.getByLabelText("Dependant code *"),{target:{value:"02"}});
    fireEvent.click(screen.getByRole("checkbox",{name:/I consent to DoctorsOnlining/}));
    fireEvent.click(screen.getByRole("button",{name:"Save"}));
    await waitFor(()=>expect(state.writes).toHaveLength(1));
    expect(state.writes[0]).toMatchObject({same_as_main_member:true,scheme_name:"Discovery Health",plan:"Classic Saver",membership_number:"123",dependent_code:"02",is_main_member:false});
  });
  it("requires a dependant code and supports switching to a different scheme", () => {
    render(<MedicalAidSection {...props} />);
    fireEvent.click(screen.getByRole("button",{name:"Save"}));
    expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({title:"Enter the dependant code"}));
    expect(state.writes).toHaveLength(0);
    fireEvent.click(screen.getByRole("checkbox",{name:"Same scheme as main member"}));
    expect(screen.getByLabelText("Membership number *")).toBeInTheDocument();
  });
});
