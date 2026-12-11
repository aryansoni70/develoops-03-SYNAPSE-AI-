# ml/: Synapse Writer (apna local model)

Ye folder local model ko train, run aur compare karne ke liye hai. Koi external AI/ML API use nahi hoti. Data **simulated** hai aur dataset card mein aisa likha hai.

## Model kya karega (aur kya nahi)

**Karega:** structured facts (database ke fields) se business text likhna.

| Task | Input (DB fields) | Output |
|---|---|---|
| `customer_message` | order, customer, tier, situation, new_time, cause, tone, language | customer ko message (English / Hindi / Hinglish) |
| `staff_task` | action type, product, units, from/to, order, vehicle, approver, why | docs/08 wala task message (fixed format) |
| `brief_summary` | disruption type, orders at risk, units short, plan costs, budget | manager ke liye 2-3 line ka brief |

**Nahi karega:** tools chalana ya planning. Planner (tools + numbers) cloud model par hi rahega, aur 1.5B ka model tool-calling ke liye bahut chhota hai. Local model sirf likhne ka kaam karta hai, aur wahi comparison ka matlab banta hai.

Model: `Qwen2.5-1.5B-Instruct` + LoRA. Aapke laptop (T1200 4 GB, 16 GB RAM) par GGUF q8_0 (~1.6 GB) aaram se chalega.

## Steps

1. **Data banao** (ho chuka hai, dobara chahiye to):
   `python ml/make_dataset.py` → `ml/data/{train,val,test_seen,test_unseen}.jsonl` (6000 / 300 / 200 / 200 rows).
2. **Drive par daalo:** poora `ml/data` folder ko Google Drive mein `MyDrive/synapse_ml/data/` ke naam se rakho.
3. **Colab:** `ml/colab/train_synapse_writer.ipynb` Colab mein kholo, Runtime = T4 GPU, upar se neeche saare cells chalao (~30-40 min).
   Result `MyDrive/synapse_ml/out/synapse-writer-q8_0.gguf` mein aayega.
4. **Laptop par chalao:** gguf ko `ml/` mein copy karo, phir
   ```
   ollama create synapse-writer -f ml/Modelfile
   ollama run synapse-writer
   ```
5. **Comparison:**
   ```
   python ml/evaluate.py --model synapse-writer                      # aapka trained model
   python ml/evaluate.py --model qwen3.5:4b --label base-qwen3.5-4b --limit 20   # bina train kiya
   python ml/evaluate.py --table                                     # sab saath mein
   ```
   Metrics: `fact_all` (saare ids, units, times, naam sahi), `exact`, `no_invent` (koi nayi number nahi), `sec`.
   `test_unseen` mein aise customers, products aur staff hain jo training mein kabhi nahi aaye, to ye asli generalisation batata hai.

## Dataset ko aur behtar kaise banayein

- Jo fields chat mein galat nikle, unke liye `make_dataset.py` mein pool ya phrasing add karo, phir dobara train karo.
- Real disruptions ka text (jo app ne actually bheja) `agent_runs`/`outbox` se nikaal kar edit karke data mein daalo.
- `test_unseen` ko kabhi train mein mat milao, warna comparison jhootha ho jayega.

## Honest limits (demo mein ye bolna)

- Labels rules se bane hain, to model rules ki quality tak hi seekh sakta hai. Uska fayda: ek hi model teen tone, teen language aur tier ke hisaab se likhta hai, aur naye naam ke saath bhi sahi chalta hai.
- Cloud model (DeepSeek) aur local model ke beech ka comparison `evaluate.py` ke numbers se hota hai: accuracy, speed, cost (local = ₹0 per call).
