/*
 * The curriculum: what a 5-year European Computer Science degree (BSc + MSc)
 * teaches, split into lesson-sized topics with prerequisites. Based on the
 * ACM/IEEE CS2023 knowledge areas and typical Dutch, German and Nordic
 * programmes. Each topic is a candidate Stutorials lesson.
 *
 * - `area` is the dependency graph the topic is drawn in (one per CS area).
 * - `group` is where it sits in the index (a CategoryGroup id in TREE).
 * - `deps` are prerequisites, in any area; the whole graph must be acyclic.
 * - `concepts` are separated by "; ".
 * - `status` is Stan's starting point: K = already known, S = skipped for now
 *   (not a priority), otherwise still to learn. The app lets him change it.
 * - `covers` lists existing lessons or simulations that already teach it.
 */

export type Sim = 'strong' | 'good' | 'light';
export type Status = 'known' | 'todo' | 'skip';

export interface CurriculumTopic {
  id: string;
  name: string;
  area: string;
  group: string;
  /** Study year, 1–3 BSc, 4–5 MSc. */
  year: string;
  sim: Sim;
  deps: string[];
  concepts: string[];
  status: Status;
  covers?: string[];
}

export interface Area {
  id: string;
  name: string;
  blurb: string;
}

export const AREAS: Area[] = [
  { id: 'math', name: 'Mathematical foundations', blurb: 'Discrete maths, number theory, algebra and information theory: the maths under cryptography, codes and compression.' },
  { id: 'numerical', name: 'Numerical and iterative methods', blurb: 'Computing with floating point, and the iterative methods that approximate what exact methods cannot afford: eigenvalues, huge linear systems, roots and optima.' },
  { id: 'programming', name: 'Programming paradigms and concurrency', blurb: 'Functional programming from first principles, and concurrency from data races to lock-free algorithms and their correctness theorems.' },
  { id: 'algorithms', name: 'Algorithms and data structures', blurb: 'The classic core, plus string algorithms, randomised and approximation algorithms, and the MSc topics beyond.' },
  { id: 'theory', name: 'Theory of computation', blurb: 'What can be computed at all, and what can be computed efficiently: decidability, P vs NP and the complexity zoo.' },
  { id: 'architecture', name: 'Computer architecture', blurb: 'From transistors and logic gates to pipelined, out-of-order CPUs, caches and GPUs.' },
  { id: 'os', name: 'Operating systems', blurb: 'Processes, scheduling, virtual memory, file systems and virtualisation: the software that shares one machine between many programs.' },
  { id: 'networks', name: 'Computer networks', blurb: 'The layers of the internet, from bits on a wire to Ethernet, IP, TCP, DNS and HTTP, and every acronym in between.' },
  { id: 'databases', name: 'Databases', blurb: 'Beyond the relational model: storage, indexes, query planning, transactions and recovery.' },
  { id: 'distributed', name: 'Parallel and distributed systems', blurb: 'Many processors and many machines: parallel speed-up, clocks, consensus, replication and the cloud.' },
  { id: 'software', name: 'Software engineering', blurb: 'Architecture, testing, analysis and the formal methods that prove programs correct.' },
  { id: 'compilers', name: 'Programming languages and compilers', blurb: 'How source code becomes machine code: parsing, type systems, intermediate representations, optimisation and runtimes.' },
  { id: 'security', name: 'Security and cryptography', blurb: 'Ciphers, hashes and public-key crypto from the maths up, and how real systems are attacked and defended.' },
  { id: 'graphics', name: 'Computer graphics and simulation', blurb: 'Rasterisation, shading, ray tracing, geometry, animation and physics engines.' },
  { id: 'hci', name: 'Human-computer interaction and visualisation', blurb: 'How people perceive and use interfaces, measured and designed.' },
  { id: 'ai', name: 'Artificial intelligence', blurb: 'Covered by the Data Science and AI degree.' },
  { id: 'society', name: 'Society, ethics and the profession', blurb: 'Law, ethics and sustainability. Not a priority for now.' },
];

const T: CurriculumTopic[] = [];
let area = '';
let group = '';
/** Adds a topic. `deps` and `concepts` are "; "-separated strings to keep this file readable. */
function t(id: string, name: string, year: string, sim: Sim, deps: string, concepts: string, status: 'K' | 'S' | '' = '', covers?: string[]): void {
  const split = (s: string) => s.split(';').map((x) => x.trim()).filter(Boolean);
  T.push({ id, name, area, group, year, sim, deps: split(deps), concepts: split(concepts), status: status === 'K' ? 'known' : status === 'S' ? 'skip' : 'todo', covers });
}
const S = 'strong', G = 'good', L = 'light';

/* ---------------------------------------------------------------- maths */
area = 'math';
group = 'math-discrete';
t('sets-relations', 'Sets, relations and functions', '1', G, '', 'equivalence relations; partial orders; injective, surjective, bijective; countable vs uncountable; Cantor’s diagonal argument', 'K');
t('proofs', 'Proof techniques', '1', L, '', 'induction; strong induction; contradiction; pigeonhole principle; invariants', 'K');
t('logic-prop', 'Propositional and predicate logic', '1', G, '', 'truth tables; CNF and DNF; De Morgan; quantifiers; resolution; SAT', 'K');
t('combinatorics', 'Combinatorics', '1', G, '', 'permutations; binomial coefficients; inclusion-exclusion; recurrences; generating functions', 'K');
t('graph-theory', 'Graph theory', '1', S, '', 'paths and trees; bipartite graphs; Euler and Hamilton paths; colouring; matchings; planarity', 'K');
group = 'math-linear';
t('linear-algebra', 'Linear algebra', '1', S, '', 'vectors and matrices; eigenvalues; SVD; PCA; change of basis', 'K');
group = 'math-calculus';
t('calculus', 'Calculus', '1', S, '', 'derivatives; gradients; Taylor series; integrals', 'K');
group = 'math-probability';
t('probability', 'Probability and statistics', '2', S, '', 'random variables; Bayes; distributions; expectation; Markov chains; hypothesis tests', 'K');
group = 'math-number';
t('modular-arithmetic', 'Modular arithmetic', '1', S, 'proofs', 'congruences; clock arithmetic; residues; modular addition and multiplication tables; modular inverse');
t('gcd-euclid', 'GCD and Euclid’s algorithm', '1', S, 'modular-arithmetic', 'greatest common divisor; Euclid’s algorithm; extended Euclid; Bézout’s identity; computing modular inverses');
t('primes', 'Primes and primality testing', '1', S, 'modular-arithmetic', 'fundamental theorem of arithmetic; sieve of Eratosthenes; prime number theorem; Fermat test; Miller-Rabin; Carmichael numbers');
t('fermat-euler', 'Fermat, Euler and fast exponentiation', '1', S, 'gcd-euclid; primes', 'Fermat’s little theorem; Euler’s totient φ; Euler’s theorem; square-and-multiply modular exponentiation');
t('crt', 'Chinese remainder theorem', '1', G, 'gcd-euclid', 'systems of congruences; CRT reconstruction; speeding up RSA with CRT');
t('discrete-log', 'Discrete logarithms', '2', G, 'fermat-euler; groups', 'primitive roots; generators; discrete logarithm problem; baby-step giant-step; why it is hard');
t('groups', 'Groups', '2', S, 'modular-arithmetic', 'group axioms; cyclic groups; subgroups; Lagrange’s theorem; symmetry groups; generators');
t('rings-fields', 'Rings and finite fields', '2', G, 'groups', 'rings; fields; polynomial arithmetic; GF(p); GF(2^n); irreducible polynomials; AES’s field');
t('elliptic-curves-math', 'Elliptic curves', '4', S, 'rings-fields', 'Weierstrass curves; point addition (chord and tangent); the group law; curves over finite fields; scalar multiplication');
group = 'math-probability';
t('information', 'Entropy and information', '2', S, 'probability', 'surprise in bits; Shannon entropy; cross-entropy; KL divergence');
t('mutual-info', 'Mutual information', '2', G, 'information', 'joint and conditional entropy; mutual information; data processing inequality; information diagrams');
t('source-coding', 'Source coding and Huffman codes', '2', S, 'information', 'prefix codes; Kraft inequality; Shannon’s source coding theorem; Huffman coding; arithmetic coding');
t('compression', 'Data compression in practice', '3', S, 'source-coding', 'run-length encoding; LZ77 and LZ78; DEFLATE (zip, PNG); transform coding; JPEG and DCT; lossy vs lossless');
t('channel-capacity', 'Noisy channels and capacity', '3', G, 'mutual-info', 'binary symmetric channel; channel capacity; noisy-channel coding theorem; Shannon-Hartley theorem', '', ['channel-capacity']);
t('ecc-codes', 'Error-correcting codes', '3', S, 'channel-capacity; rings-fields', 'Hamming distance; parity; Hamming(7,4); CRC as polynomial division; Reed-Solomon (QR codes, CDs); LDPC', '', ['ecc-codes']);

/* ----------------------------------------------- numerical and iterative */
area = 'numerical';
group = 'math-numerical';
t('floating-point', 'Floating point (IEEE 754)', '1', S, 'calculus', 'sign, exponent, mantissa; machine epsilon; rounding; subnormals; NaN and infinity; catastrophic cancellation; FP16, BF16, FP8');
t('conditioning', 'Conditioning and stability', '2', G, 'floating-point; linear-algebra', 'vector and matrix norms; condition number; ill-conditioned problems; forward vs backward error; stable vs unstable algorithms');
t('convergence', 'Fixed-point iteration and convergence', '2', S, 'calculus; floating-point', 'fixed-point iteration x = g(x); contraction mappings (Banach); order of convergence (linear, quadratic); residuals; stopping criteria');
t('root-finding', 'Root finding', '2', S, 'convergence', 'bisection; Newton-Raphson; secant method; regula falsi; basins of attraction; Newton fractals');
t('direct-solvers', 'Direct linear solvers (the baseline)', '2', G, 'linear-algebra; conditioning', 'Gaussian elimination; LU with pivoting; Cholesky; QR (Householder, Gram-Schmidt); O(n³) cost; fill-in in sparse matrices');
t('direct-vs-iterative', 'Direct vs iterative: when to iterate', '2', G, 'direct-solvers; convergence', 'O(n³) vs O(k·nnz) cost; sparsity; memory; accuracy on demand; warm starts; matrix-free methods; when a direct solve is still better');
t('stationary-iterations', 'Jacobi, Gauss-Seidel and SOR', '2', S, 'direct-vs-iterative', 'matrix splitting; Jacobi; Gauss-Seidel; successive over-relaxation; spectral radius; diagonal dominance');
t('power-iteration', 'Power iteration and PageRank', '2', S, 'convergence; linear-algebra', 'power iteration; dominant eigenvalue; Rayleigh quotient; convergence rate |λ2/λ1|; deflation; PageRank');
t('inverse-iteration', 'Inverse and Rayleigh quotient iteration', '3', S, 'power-iteration; direct-solvers', 'inverse iteration; shifts; Rayleigh quotient iteration; cubic convergence');
t('qr-algorithm', 'The QR algorithm (how eig() works)', '3', S, 'inverse-iteration', 'QR iteration; Hessenberg reduction; Wilkinson shifts; deflation; what LAPACK and numpy.linalg.eig do');
t('krylov', 'Krylov subspaces: Arnoldi and Lanczos', '4', S, 'power-iteration; direct-solvers', 'Krylov subspace; Arnoldi iteration; Lanczos; Ritz values; finding a few extreme eigenvalues of huge sparse matrices');
t('conjugate-gradient', 'Steepest descent and conjugate gradient', '3', S, 'stationary-iterations; krylov', 'steepest descent zig-zag; A-conjugate directions; conjugate gradient (CG); convergence vs √κ; CG as a Krylov method');
t('gmres', 'GMRES and non-symmetric solvers', '4', G, 'conjugate-gradient', 'GMRES; restarts; BiCGSTAB; minimum-residual methods');
t('preconditioning', 'Preconditioning', '4', G, 'conjugate-gradient', 'why κ matters; Jacobi preconditioner; incomplete LU and Cholesky; preconditioned CG');
t('multigrid', 'Multigrid', '4', S, 'stationary-iterations', 'smoothing high frequencies; restriction and prolongation; V-cycle; W-cycle; O(n) Poisson solvers');
t('iterative-svd', 'Iterative and randomised SVD', '4', G, 'krylov', 'truncated SVD; Lanczos bidiagonalisation; randomised SVD; alternating least squares for matrix factorisation');
t('newton-optimization', 'Newton and quasi-Newton optimisation', '3', S, 'root-finding', 'Newton’s method for minima; Hessians; BFGS; L-BFGS; line search; Wolfe conditions; trust regions');
t('iterative-refinement', 'Iterative refinement and mixed precision', '4', G, 'direct-solvers; floating-point', 'residual correction; mixed-precision solvers; FP16 tensor cores with FP64 accuracy');
t('ode-solvers', 'ODE solvers and time stepping', '2', S, 'convergence', 'explicit Euler; Runge-Kutta (RK4); implicit Euler; stiffness; adaptive step size; symplectic integrators');
t('pde-relaxation', 'Solving PDEs on grids', '3', S, 'stationary-iterations; ode-solvers', 'finite differences; Laplace and Poisson equations by relaxation; heat equation; CFL condition');
t('monte-carlo', 'Monte Carlo methods', '2', S, 'probability; convergence', 'Monte Carlo integration; 1/√N error; variance reduction; importance sampling; MCMC; Metropolis-Hastings; Gibbs sampling');

/* ------------------------------------------- programming and concurrency */
area = 'programming';
group = 'prog-basics';
t('imperative', 'Imperative programming', '1', S, '', 'variables; control flow; scope; recursion; call stack', 'K');
t('memory-model', 'Stack, heap and pointers', '1', S, 'imperative', 'stack vs heap; pointers and references; malloc and free; leaks; dangling pointers', 'K');
t('oop', 'Object-oriented programming', '1', G, 'imperative', 'classes; inheritance; polymorphism; encapsulation; interfaces; SOLID', 'K');
t('types', 'Types and generics', '2', L, 'imperative', 'static vs dynamic typing; generics; type inference; null safety', 'K');
t('testing', 'Testing and debugging', '1', L, 'imperative', 'unit and integration tests; TDD; coverage; debuggers', 'K');
group = 'prog-functional';
t('fp-basics', 'Pure functions and immutability', '2', G, 'imperative', 'pure functions; side effects; referential transparency; immutability; expressions vs statements');
t('higher-order', 'Higher-order functions', '2', S, 'fp-basics', 'functions as values; map, filter, fold/reduce; closures; currying; partial application; function composition');
t('recursion-fp', 'Recursion the functional way', '2', S, 'fp-basics', 'structural recursion; tail calls; tail-call optimisation; accumulators; recursion schemes');
t('adts', 'Algebraic data types and pattern matching', '2', G, 'fp-basics; types', 'sum and product types; pattern matching; Option/Maybe and Result instead of null; making illegal states unrepresentable');
t('lazy-eval', 'Lazy evaluation and streams', '2', S, 'higher-order', 'strict vs lazy evaluation; thunks; infinite lists; generators; memoisation');
t('monads', 'Functors and monads', '3', G, 'adts; higher-order', 'functors; applicatives; monads (Maybe, List, State, IO); bind and do-notation; why promises and async/await are monadic');
t('persistent-ds', 'Persistent data structures', '3', S, 'adts; trees', 'structural sharing; persistent lists and trees; HAMT (Clojure, Immutable.js); zippers; undo for free');
group = 'prog-concurrency';
t('threads-basics', 'Threads and interleavings', '2', S, 'imperative', 'processes vs threads; shared memory; interleavings; non-determinism; why concurrency is hard');
t('race-conditions', 'Race conditions', '2', S, 'threads-basics', 'data races; atomicity violations; check-then-act; read-modify-write; critical sections');
t('locks', 'Locks and mutual exclusion', '2', S, 'race-conditions', 'mutex; spinlocks; Peterson’s and Dekker’s algorithms; read-write locks; lock granularity; lock ordering');
t('semaphores-monitors', 'Semaphores, monitors and condition variables', '2', S, 'locks', 'semaphores; monitors; condition variables; spurious wake-ups; producer-consumer; readers-writers; dining philosophers');
t('deadlock', 'Deadlock, livelock and starvation', '2', S, 'semaphores-monitors', 'Coffman conditions; wait-for graphs; prevention vs avoidance (Banker’s algorithm); livelock; starvation; priority inversion');
t('memory-consistency', 'Memory consistency models', '3', S, 'race-conditions; cache-design', 'sequential consistency; store buffers; TSO (x86); weak ordering (ARM); acquire/release; memory fences; the C++ and Java memory models');
t('atomics-lockfree', 'Atomics and lock-free algorithms', '3', S, 'memory-consistency', 'atomic operations; compare-and-swap (CAS); lock-free vs wait-free; ABA problem; Treiber stack; Michael-Scott queue; hazard pointers');
t('linearizability', 'Linearizability and progress theorems', '4', G, 'atomics-lockfree', 'linearizability; sequential consistency as a correctness condition; progress guarantees; consensus number; Herlihy’s hierarchy; impossibility results');
t('async-await', 'Event loops, futures and async/await', '2', S, 'threads-basics; higher-order', 'event loop; callbacks; futures and promises; async/await; coroutines; green threads; structured concurrency');
t('actors-csp', 'Message passing: actors and channels', '3', S, 'async-await', 'actor model (Erlang, Akka); CSP and channels (Go); supervision trees; shared memory vs message passing');
t('concurrent-ds', 'Concurrent data structures and thread pools', '3', S, 'atomics-lockfree', 'concurrent hash maps; work-stealing deques; thread pools; fork/join; parallel iterators');
t('transactional-memory', 'Transactional memory', '4', G, 'linearizability', 'software transactional memory (STM); hardware TM; optimistic concurrency');
t('concurrency-verification', 'Verifying concurrent programs', '4', G, 'deadlock; linearizability; model-checking', 'race detectors (ThreadSanitizer); model checking interleavings; TLA+ specifications; proving Peterson’s algorithm');

/* ------------------------------------------- algorithms and data structures */
area = 'algorithms';
group = 'alg-structures';
t('complexity', 'Complexity analysis', '1', G, 'proofs', 'Big-O, Θ, Ω; amortised analysis; Master theorem', 'K');
t('linear-ds', 'Arrays, lists, stacks and queues', '1', S, 'imperative', 'dynamic arrays; linked lists; stacks; queues; ring buffers', 'K');
t('hashing', 'Hash tables', '2', S, 'linear-ds', 'hash functions; chaining; open addressing; load factor', 'K');
t('trees', 'Trees and heaps', '2', S, 'linear-ds', 'BST; AVL; red-black; B-trees; tries; heaps', 'K');
group = 'alg-design';
t('sorting', 'Sorting', '1', S, 'complexity', 'insertion, merge, quick, heap, radix sort; stability; Ω(n log n)', 'K');
t('design-paradigms', 'Design paradigms', '2', S, 'complexity', 'divide and conquer; greedy; dynamic programming; backtracking', 'K');
group = 'alg-graphs';
t('graph-traversal', 'Graph traversal', '2', S, 'graph-theory; linear-ds', 'BFS; DFS; topological sort; strongly connected components', 'K');
t('shortest-paths', 'Shortest paths', '2', S, 'graph-traversal', 'Dijkstra; Bellman-Ford; Floyd-Warshall; A*', 'K');
t('spanning-flows', 'Spanning trees and flows', '2', S, 'graph-traversal', 'Kruskal; Prim; union-find; max-flow; min-cut', 'K');
t('comp-geometry', 'Computational geometry', '3', S, 'sorting', 'convex hull; sweep line; Voronoi; Delaunay; k-d trees', 'K');
group = 'alg-strings';
t('kmp', 'Knuth-Morris-Pratt', '2', S, 'complexity', 'naive search; prefix (failure) function; linear-time matching; the KMP automaton');
t('rabin-karp', 'Rabin-Karp and rolling hashes', '2', S, 'hashing', 'rolling hash; polynomial hashing; false positives; multi-pattern search; plagiarism detection');
t('boyer-moore', 'Boyer-Moore', '2', S, 'kmp', 'bad-character rule; good-suffix rule; skipping ahead; why grep is fast');
t('aho-corasick', 'Aho-Corasick', '3', S, 'kmp; trees; finite-automata', 'trie of patterns; failure links; many patterns at once; virus scanners and filters');
t('edit-distance', 'Edit distance and sequence alignment', '2', S, 'design-paradigms', 'Levenshtein distance; DP table; Needleman-Wunsch; Smith-Waterman; diff (Myers’ algorithm); longest common subsequence');
t('suffix-structures', 'Suffix arrays and suffix trees', '3', S, 'sorting; trees', 'suffix array; LCP array; suffix tree; Ukkonen; suffix automaton; longest repeated substring');
t('bwt', 'Burrows-Wheeler transform and FM-index', '4', S, 'suffix-structures', 'BWT; move-to-front; bzip2; FM-index; searching genomes in compressed space');
t('regex-engines', 'Regular expression engines', '3', S, 'finite-automata', 'Thompson’s construction; backtracking vs automaton engines; catastrophic backtracking (ReDoS); RE2');
group = 'alg-random';
t('randomized-basics', 'Randomised algorithms', '3', S, 'sorting; probability', 'Las Vegas vs Monte Carlo; expected running time; randomised quicksort; quickselect; random sampling');
t('probabilistic-ds', 'Probabilistic data structures', '3', S, 'randomized-basics; hashing', 'Bloom filters; counting Bloom filters; skip lists; treaps; Count-Min sketch');
t('hashing-theory', 'Universal hashing and hashing schemes', '3', S, 'randomized-basics', 'universal hashing; k-independence; cuckoo hashing; Robin Hood hashing; perfect hashing; consistent hashing');
t('concentration', 'Concentration bounds', '4', G, 'randomized-basics', 'union bound; Markov, Chebyshev; Chernoff and Hoeffding bounds; balls into bins; power of two choices');
t('random-walks-alg', 'Random walks in algorithms', '4', S, 'concentration', 'random walks on graphs; mixing time; randomised 2-SAT; Karger’s min-cut');
t('streaming', 'Streaming algorithms', '4', S, 'probabilistic-ds', 'one pass, little memory; reservoir sampling; Misra-Gries heavy hitters; HyperLogLog; Count-Min sketch');
t('lsh', 'Locality-sensitive hashing and ANN search', '4', S, 'hashing-theory', 'locality-sensitive hashing; MinHash; SimHash; approximate nearest neighbours; HNSW graphs');
group = 'alg-approx';
t('approx-basics', 'Approximation algorithms', '4', S, 'np-complete; design-paradigms', 'approximation ratio; 2-approximation for vertex cover; greedy set cover (ln n); lower bounds via OPT');
t('tsp-approx', 'Approximating the travelling salesman', '4', S, 'approx-basics; spanning-flows', 'metric TSP; MST doubling 2-approximation; Christofides 1.5; 2-opt local search');
t('linear-programming', 'Linear programming', '3', S, 'linear-algebra', 'feasible region; simplex method; duality; interior-point methods; integer programming');
t('lp-rounding', 'LP relaxation and rounding', '4', G, 'linear-programming; approx-basics', 'LP relaxation; integrality gap; deterministic and randomised rounding; primal-dual method');
t('ptas', 'PTAS and FPTAS', '4', G, 'approx-basics', 'polynomial-time approximation schemes; FPTAS for knapsack; trading accuracy for time');
t('local-search', 'Local search and metaheuristics', '3', S, 'design-paradigms', 'hill climbing; simulated annealing; tabu search; local optima', 'K');
group = 'alg-advanced';
t('amortized-advanced', 'Amortisation in depth', '4', S, 'trees; complexity', 'potential method; splay trees; Fibonacci heaps; union-find’s inverse Ackermann bound');
t('online-algorithms', 'Online algorithms', '4', S, 'amortized-advanced', 'competitive analysis; ski rental; paging and LRU; k-server; randomised online algorithms');
t('parameterized', 'Parameterised algorithms', '5', G, 'np-complete', 'fixed-parameter tractability (FPT); kernelisation; bounded search trees; treewidth');
t('external-memory', 'External-memory and cache-oblivious algorithms', '4', S, 'trees; caches', 'I/O model; B-trees revisited; external merge sort; cache-oblivious algorithms; van Emde Boas layout');
t('fine-grained', 'Fine-grained complexity', '5', L, 'np-complete', 'SETH; 3SUM conjecture; APSP conjecture; conditional lower bounds');
t('algorithmic-game-theory', 'Algorithmic game theory', '5', S, 'linear-programming', 'Nash equilibria; price of anarchy; mechanism design; auctions (VCG); stable matching');

/* ------------------------------------------------- theory of computation */
area = 'theory';
group = 'cs-theory';
t('finite-automata', 'Finite automata and regular languages', '2', S, 'sets-relations', 'DFA; NFA; subset construction; regular expressions; pumping lemma', 'K');
t('context-free', 'Context-free grammars and pushdown automata', '2', S, 'finite-automata', 'CFG; PDA; parse trees; ambiguity; CYK', 'K');
t('turing-machines', 'Turing machines', '2', S, 'context-free', 'TM; universal TM; Church-Turing thesis', 'K', ['turing', 'register']);
t('decidability', 'Decidability and the halting problem', '2', S, 'turing-machines', 'decidable vs recognisable; diagonalisation; the halting problem; undecidable problems');
t('reductions-computability', 'Reductions and Rice’s theorem', '3', G, 'decidability', 'many-one reductions; Rice’s theorem; Post correspondence problem; undecidable tilings; undecidability in cellular automata');
t('recursion-theorem', 'Recursion theorem and the arithmetical hierarchy', '4', G, 'reductions-computability', 'Kleene’s recursion theorem; quines; oracle machines; Turing degrees; arithmetical hierarchy');
t('time-complexity', 'Time complexity and the class P', '3', G, 'turing-machines; complexity', 'P; polynomial-time reductions; time hierarchy theorem; robustness of P');
t('np-complete', 'NP and NP-completeness', '3', S, 'time-complexity', 'NP as verifiable; certificates; Cook-Levin; 3-SAT; Karp’s 21 problems; reduction zoo (clique, vertex cover, Hamiltonian path); NP-hard');
t('conp-ph', 'co-NP and the polynomial hierarchy', '4', G, 'np-complete', 'co-NP; oracles; polynomial hierarchy; Σ and Π levels');
t('space-complexity', 'Space complexity', '4', G, 'time-complexity', 'L; NL; PSPACE; Savitch’s theorem; TQBF; games as PSPACE-complete problems');
t('randomized-classes', 'Randomised complexity classes', '4', G, 'np-complete; randomized-basics', 'BPP; RP; ZPP; amplification; derandomisation; primality in P');
t('interactive-proofs', 'Interactive proofs and the PCP theorem', '5', G, 'randomized-classes; space-complexity', 'interactive proofs; IP = PSPACE; zero-knowledge; probabilistically checkable proofs; PCP theorem');
t('hardness-approx', 'Hardness of approximation', '5', L, 'interactive-proofs; approx-basics', 'gap reductions; inapproximability; Unique Games conjecture');
t('circuit-complexity', 'Circuit complexity', '4', G, 'time-complexity; combinational', 'Boolean circuits; circuit size and depth; P/poly; AC0; NC; parity not in AC0');
t('kolmogorov', 'Kolmogorov complexity', '4', G, 'decidability; information', 'shortest program length; incompressible strings; uncomputability of K; Chaitin’s Ω; randomness');
t('quantum-computing', 'Quantum computing basics', '5', S, 'linear-algebra; probability; time-complexity', 'qubits; Bloch sphere; superposition; entanglement; quantum gates; Grover; Shor; BQP');

/* ---------------------------------------------------------- architecture */
area = 'architecture';
group = 'hw-logic';
t('binary-numbers', 'Binary numbers and two’s complement', '1', S, '', 'binary and hexadecimal; unsigned vs signed; two’s complement; overflow; sign extension; endianness');
t('transistors', 'Transistors and CMOS', '1', G, '', 'transistors as switches; CMOS gates; power and heat; Moore’s law; Dennard scaling');
t('logic-gates', 'From logic gates to an adder', '1', S, 'binary-numbers; logic-prop; transistors', 'Boolean algebra; AND, OR, NOT, XOR; NAND universality; truth tables to circuits; half and full adders');
t('combinational', 'Combinational circuits and the ALU', '1', S, 'logic-gates', 'multiplexers; decoders; Karnaugh maps; ripple-carry vs carry-lookahead adders; the ALU');
t('sequential', 'Latches, flip-flops and clocks', '1', S, 'combinational', 'SR latch; D flip-flop; clock edges; registers; counters; setup and hold time; critical path');
t('fsm-hardware', 'Finite state machines in hardware', '1', S, 'sequential; finite-automata', 'Moore and Mealy machines; state encoding; traffic-light controller; control units as FSMs');
t('hdl', 'Hardware description languages and FPGAs', '4', G, 'sequential', 'Verilog; VHDL; synthesis; FPGA lookup tables; ASIC vs FPGA; SoC');
group = 'hw-cpu';
t('isa', 'Instruction set architectures', '1', G, 'binary-numbers', 'ISA; registers; instruction formats; RISC vs CISC; x86, ARM, RISC-V');
t('assembly', 'Assembly and calling conventions', '1', G, 'isa; memory-model', 'assembly language; addressing modes; stack frames; calling conventions; ABI; how C becomes assembly');
t('single-cycle', 'A simple CPU: datapath and control', '2', S, 'isa; combinational; sequential', 'fetch-decode-execute; datapath; register file; control unit; single-cycle CPU');
t('cpu-pipeline', 'How a CPU runs code: pipelining', '2', S, 'single-cycle', '5-stage pipeline (IF, ID, EX, MEM, WB); throughput vs latency; CPI; pipeline registers');
t('hazards', 'Pipeline hazards', '2', S, 'cpu-pipeline', 'data, control and structural hazards; forwarding; stalls and bubbles; load-use hazard');
t('branch-prediction', 'Branch prediction', '3', S, 'hazards', 'static prediction; 2-bit saturating counters; branch target buffer; gshare; TAGE; misprediction cost');
t('out-of-order', 'Superscalar and out-of-order execution', '3', S, 'hazards', 'superscalar issue; instruction-level parallelism; register renaming; Tomasulo’s algorithm; reorder buffer (ROB)');
t('speculation', 'Speculative execution', '4', S, 'out-of-order; branch-prediction', 'speculation and rollback; transient execution; why Spectre was possible');
t('multicore', 'Multicore and SMT', '3', G, 'out-of-order', 'power wall; multicore; simultaneous multithreading (hyper-threading); heterogeneous cores (big.LITTLE)');
group = 'hw-memory';
t('caches', 'Caches and the memory hierarchy', '2', S, 'isa', 'locality; registers, L1, L2, L3, DRAM, SSD; latency numbers; hit rate; average memory access time');
t('cache-design', 'How a cache works inside', '2', S, 'caches', 'direct-mapped; set-associative; fully associative; tags, index, offset; LRU replacement; write-back vs write-through; 3 Cs of misses');
t('cache-coherence', 'Cache coherence', '3', S, 'cache-design; multicore', 'coherence problem; snooping; MESI protocol; directory protocols; false sharing');
t('dram', 'DRAM and memory technology', '2', G, 'caches; transistors', 'SRAM vs DRAM; rows, columns and banks; refresh; DDR; bandwidth vs latency; HBM');
t('virtual-memory-hw', 'Address translation hardware', '2', S, 'cache-design', 'MMU; page tables in hardware; TLB; page walks; huge pages');
t('storage-devices', 'Storage devices', '2', G, 'dram', 'hard disks (seek, rotation); flash and SSDs; wear levelling; NVMe; IOPS');
group = 'hw-io';
t('io-interrupts', 'Buses, interrupts and DMA', '2', S, 'isa', 'polling vs interrupts; interrupt handlers; DMA; memory-mapped I/O; buses; PCIe; USB');
group = 'hw-gpu';
t('simd', 'SIMD and vector instructions', '3', S, 'out-of-order', 'SIMD; vector registers; SSE, AVX, NEON; auto-vectorisation; data layout (AoS vs SoA)');
t('gpu-parallelism', 'How GPUs run thousands of threads', '3', S, 'simd; cache-design', 'SIMT; warps and wavefronts; streaming multiprocessors; occupancy; memory coalescing; shared memory; divergence');
t('gpu-hardware-graphics', 'GPU graphics hardware', '4', G, 'gpu-parallelism', 'fixed-function units; rasteriser; texture units; ROPs; tensor cores; RT cores');
t('accelerators', 'AI accelerators: TPUs and NPUs', '4', S, 'gpu-parallelism', 'systolic arrays; TPU; NPU; matrix units; low-precision arithmetic; FPGAs and ASICs for ML');

/* ----------------------------------------------------- operating systems */
area = 'os';
group = 'os-processes';
t('os-intro', 'What an operating system does', '2', G, 'io-interrupts', 'kernel; user vs kernel mode; system calls; traps; monolithic vs microkernel');
t('processes', 'Processes', '2', S, 'os-intro', 'process; address space; PCB; process states; fork, exec, wait; zombies and orphans');
t('threads-os', 'Kernel threads and context switches', '2', S, 'processes; threads-basics', 'kernel vs user threads; context switch; thread control block; cost of switching');
t('scheduling', 'CPU scheduling', '2', S, 'processes', 'FCFS; SJF; SRTF; round robin; priority scheduling; MLFQ; turnaround and response time; Gantt charts');
t('advanced-scheduling', 'Real schedulers', '3', S, 'scheduling', 'Linux CFS; EEVDF; multiprocessor scheduling; load balancing; real-time scheduling (EDF, RMS); priority inversion');
t('os-sync', 'Synchronisation inside the kernel', '3', G, 'threads-os; locks', 'futexes; kernel spinlocks; disabling interrupts; RCU');
t('ipc', 'Inter-process communication', '2', G, 'processes', 'pipes; signals; shared memory; message queues; Unix domain sockets');
group = 'os-memory';
t('paging', 'Virtual memory and paging', '2', S, 'processes; virtual-memory-hw', 'pages and frames; page tables; multi-level page tables; address translation; segmentation; protection bits');
t('page-replacement', 'Page faults and replacement', '2', S, 'paging', 'demand paging; page faults; FIFO, LRU, Clock, OPT; Belady’s anomaly; working set; thrashing; swapping');
t('memory-allocators', 'Memory allocators', '3', S, 'paging; memory-model', 'free lists; first fit vs best fit; buddy allocator; slab allocator; fragmentation; how malloc works');
group = 'os-storage';
t('file-systems', 'File systems', '2', S, 'storage-devices', 'files and directories; inodes; FAT; ext4; block allocation; hard and soft links');
t('journaling', 'Crash consistency and journaling', '3', S, 'file-systems', 'crash consistency; fsck; journaling; copy-on-write file systems (ZFS, Btrfs); snapshots');
t('raid', 'RAID', '3', S, 'file-systems', 'RAID 0, 1, 5, 6, 10; parity; rebuilds; mirroring vs striping');
t('io-os', 'Drivers and asynchronous I/O', '3', G, 'os-intro; io-interrupts', 'device drivers; buffering; I/O scheduling; select, poll, epoll; io_uring');
group = 'os-virtualisation';
t('virtualization', 'Virtual machines and hypervisors', '3', S, 'paging; os-intro', 'type 1 and type 2 hypervisors; trap-and-emulate; hardware virtualisation (VT-x, AMD-V); nested page tables; paravirtualisation');
t('containers', 'Containers', '3', G, 'virtualization', 'namespaces; cgroups; Docker; images and layers; OCI; containers vs VMs');
t('os-boot', 'How a computer boots', '3', G, 'os-intro', 'BIOS and UEFI; bootloader; kernel init; init and systemd; secure boot');

/* -------------------------------------------------------------- networks */
area = 'networks';
group = 'net-basics';
t('net-layers', 'Layers: the OSI and TCP/IP models', '2', S, '', 'OSI 7-layer model; TCP/IP model; encapsulation; headers; protocols; RFCs; packets, frames and segments', '', ['net-layers']);
t('net-performance', 'Bandwidth, latency and throughput', '2', S, 'net-layers', 'bandwidth; latency (propagation, transmission, queuing); RTT; bandwidth-delay product; jitter; packet loss');
t('physical-layer', 'Signals and the physical layer', '2', S, 'net-layers; channel-capacity', 'line coding; modulation (AM, FM, QAM); Nyquist; Shannon-Hartley; copper, fibre, radio');
group = 'net-link';
t('error-detection', 'Error detection', '2', S, 'net-layers; ecc-codes', 'parity; Internet checksum; CRC; forward error correction');
t('ethernet', 'Ethernet and switches', '2', S, 'error-detection', 'frames; MAC addresses; CSMA/CD; switches and MAC learning; broadcast domains; VLANs; spanning tree protocol (STP)');
t('wifi', 'Wi-Fi', '2', S, 'ethernet; physical-layer', '802.11; CSMA/CA; hidden terminal problem; RTS/CTS; channels and interference; WPA');
t('arp', 'ARP: from IP to MAC', '2', S, 'ethernet; ipv4', 'ARP requests and replies; ARP cache; gratuitous ARP; ARP spoofing');
group = 'net-internet';
t('ipv4', 'IP addresses and packets', '2', S, 'net-layers', 'IPv4 header; TTL; fragmentation; subnets; CIDR notation; subnet masks; routers vs switches');
t('nat-dhcp', 'DHCP and NAT', '2', S, 'ipv4', 'DHCP lease process; private address ranges; NAT and PAT; port forwarding; NAT traversal (STUN, TURN)');
t('ipv6', 'IPv6', '2', G, 'ipv4', 'IPv6 addresses; SLAAC; neighbour discovery; dual stack; why IPv6 took so long');
t('icmp', 'ICMP, ping and traceroute', '2', S, 'ipv4', 'ICMP messages; ping; traceroute and TTL; path MTU discovery');
t('routing-intra', 'Routing: distance vector and link state', '2', S, 'ipv4; shortest-paths', 'routing tables; longest prefix match; distance vector (RIP); count to infinity; link state (OSPF); Dijkstra in routers');
t('bgp', 'BGP and the internet’s structure', '3', S, 'routing-intra', 'autonomous systems (AS); BGP; path-vector routing; peering and transit; BGP hijacks and leaks; RPKI');
group = 'net-transport';
t('udp', 'Ports, sockets and UDP', '2', G, 'ipv4', 'ports; sockets; UDP datagrams; multiplexing; when UDP is the right choice');
t('tcp-basics', 'TCP connections', '2', S, 'udp', '3-way handshake; sequence and acknowledgement numbers; connection teardown; TCP state machine; SYN flood');
t('reliable-transfer', 'Reliable transfer and sliding windows', '2', S, 'tcp-basics; net-performance', 'stop-and-wait; sliding window; Go-Back-N; Selective Repeat; retransmission timeouts; fast retransmit');
t('flow-control', 'Flow control', '2', S, 'reliable-transfer', 'receive window; zero window; window scaling; Nagle’s algorithm; delayed ACKs');
t('congestion-control', 'TCP congestion control', '2', S, 'flow-control', 'congestion window; slow start; AIMD; fast recovery; Reno; CUBIC; BBR; bufferbloat; fairness');
t('quic', 'QUIC and HTTP/3', '4', S, 'congestion-control; tls', 'head-of-line blocking; QUIC streams; 0-RTT; connection migration; HTTP/3');
group = 'net-apps';
t('dns', 'DNS', '2', S, 'udp', 'domain hierarchy; root and TLD servers; recursive vs authoritative resolvers; A, AAAA, CNAME, MX, TXT records; caching and TTL; DNSSEC');
t('http', 'HTTP', '2', S, 'tcp-basics; dns', 'requests and responses; methods; status codes; headers; cookies; caching; HTTP/1.1 keep-alive; HTTP/2 multiplexing');
t('web-apis', 'Web APIs and real-time protocols', '2', G, 'http', 'REST; JSON; gRPC and protobuf; GraphQL; WebSockets; server-sent events; WebRTC');
t('email-protocols', 'Email protocols', '3', L, 'dns', 'SMTP; IMAP; POP3; SPF; DKIM; DMARC');
t('cdn-loadbalancing', 'CDNs, load balancers and proxies', '3', S, 'http; bgp', 'CDNs; anycast; L4 vs L7 load balancing; reverse proxies; health checks');
group = 'net-advanced';
t('sdn', 'Software-defined networking', '4', G, 'routing-intra', 'control vs data plane; SDN; OpenFlow; P4; network function virtualisation (NFV)');
t('mobile-networks', 'Cellular networks: 4G and 5G', '4', S, 'wifi', 'cells and handover; LTE; 5G; MIMO; beamforming');

/* ------------------------------------------------------------- databases */
area = 'databases';
group = 'db-model';
t('relational-model', 'The relational model and SQL', '1', G, 'sets-relations', 'relational algebra; SQL; keys; joins', 'K');
t('sql-advanced', 'Advanced SQL', '2', G, 'relational-model', 'subqueries; window functions; CTEs and recursive queries; views; NULL and three-valued logic');
t('normalization', 'ER modelling and normalisation', '2', G, 'relational-model', 'ER diagrams; functional dependencies; 1NF, 2NF, 3NF, BCNF; denormalisation trade-offs');
group = 'db-engine';
t('db-storage', 'How databases store data', '3', S, 'relational-model; storage-devices', 'pages; heap files; slotted pages; buffer pool; row vs column storage');
t('indexes', 'Indexes and B+ trees', '3', S, 'db-storage; trees', 'B+ trees; clustered vs secondary indexes; hash indexes; covering indexes; index selectivity');
t('lsm-trees', 'LSM trees', '3', S, 'indexes; probabilistic-ds', 'memtable; SSTables; compaction; write amplification; Bloom filters in RocksDB and Cassandra');
t('query-execution', 'Query execution and joins', '3', S, 'indexes', 'iterator (Volcano) model; nested-loop, hash and sort-merge joins; external sort; vectorised execution');
t('query-optimization', 'Query optimisation', '3', S, 'query-execution', 'query plans; cost models; cardinality estimation; join ordering (System R); reading EXPLAIN');
group = 'db-transactions';
t('transactions', 'Transactions and isolation levels', '2', S, 'relational-model', 'ACID; schedules; serialisability; anomalies (dirty read, lost update, write skew); isolation levels');
t('concurrency-control', 'Concurrency control', '3', S, 'transactions; locks', 'two-phase locking (2PL); strict 2PL; timestamp ordering; optimistic concurrency control; MVCC; snapshot isolation');
t('recovery', 'Logging and recovery', '3', S, 'transactions; db-storage', 'write-ahead log (WAL); undo and redo; checkpoints; ARIES');
group = 'db-beyond';
t('nosql', 'NoSQL data models', '3', G, 'relational-model', 'key-value; document; wide-column; graph databases; BASE; schema-on-read');
t('data-processing', 'Big data processing and warehouses', '3', G, 'query-execution', 'OLTP vs OLAP; MapReduce; Spark; columnar formats (Parquet); data warehouses; star schema');
t('vector-databases', 'Vector databases', '4', S, 'lsh; indexes', 'embeddings as keys; ANN indexes (HNSW, IVF, PQ); hybrid search');

/* -------------------------------------------- parallel and distributed */
area = 'distributed';
group = 'dist-parallel';
t('parallel-laws', 'Speed-up: Amdahl and Gustafson', '3', S, 'complexity', 'speed-up; efficiency; Amdahl’s law; Gustafson’s law; work and span');
t('parallel-patterns', 'Parallel patterns', '3', S, 'parallel-laws', 'data vs task parallelism; map; reduce; parallel prefix sum (scan); stencils; partitioning');
t('shared-memory-parallel', 'Shared-memory parallelism', '3', G, 'parallel-patterns; cache-coherence', 'OpenMP; parallel loops; false sharing; NUMA effects');
t('message-passing-parallel', 'MPI and collectives', '4', S, 'parallel-patterns', 'MPI; point-to-point; broadcast; all-reduce; ring all-reduce in distributed training');
t('gpu-programming', 'GPU programming', '3', S, 'gpu-parallelism; parallel-patterns', 'kernels; grids and workgroups; CUDA and WGSL compute; reductions and scans on the GPU; atomics');
group = 'dist-foundations';
t('dist-models', 'Distributed system models', '3', G, 'net-layers', 'synchronous vs asynchronous; crash, omission and Byzantine failures; partial failure; fallacies of distributed computing');
t('rpc', 'RPC, retries and idempotency', '3', S, 'dist-models; web-apis', 'remote procedure calls; timeouts; retries; exponential backoff; idempotency; at-least-once vs at-most-once');
t('logical-clocks', 'Lamport and vector clocks', '3', S, 'dist-models', 'happens-before; Lamport clocks; vector clocks; causality');
t('physical-clocks', 'Physical clocks', '3', G, 'dist-models', 'clock skew and drift; NTP; PTP; Google’s TrueTime');
t('snapshots', 'Global snapshots', '4', S, 'logical-clocks', 'consistent cuts; Chandy-Lamport snapshot algorithm; termination detection');
t('failure-detection', 'Failure detection and gossip', '4', S, 'dist-models', 'heartbeats; failure detectors; phi accrual; gossip protocols; SWIM');
group = 'dist-consensus';
t('leader-election', 'Leader election', '3', S, 'dist-models', 'bully algorithm; ring election; leases; split brain');
t('two-phase-commit', 'Two-phase commit', '3', S, 'transactions; dist-models', '2PC; coordinator failure and blocking; 3PC; distributed transactions');
t('flp-cap', 'Impossibility: FLP and CAP', '4', G, 'dist-models', 'FLP impossibility; CAP theorem; PACELC; what the theorems really say');
t('paxos', 'Paxos', '4', S, 'flp-cap; leader-election', 'proposers, acceptors, learners; prepare and accept phases; Multi-Paxos');
t('raft', 'Raft', '3', S, 'flp-cap; leader-election', 'terms; leader election; log replication; commit index; safety; membership changes');
t('bft', 'Byzantine fault tolerance', '4', S, 'raft', 'Byzantine generals; n ≥ 3f + 1; PBFT; HotStuff');
t('blockchain', 'Blockchains and Nakamoto consensus', '4', S, 'bft; hash-functions', 'Merkle trees; proof of work; longest chain rule; proof of stake; smart contracts');
group = 'dist-data';
t('replication', 'Replication', '3', S, 'rpc', 'primary-backup; multi-leader; leaderless; quorums (R + W > N); read repair; anti-entropy');
t('consistency-models', 'Consistency models', '4', S, 'replication; logical-clocks; linearizability', 'linearisability; sequential; causal; eventual consistency; read-your-writes; session guarantees');
t('crdts', 'CRDTs and collaborative editing', '4', S, 'consistency-models', 'G-counter; PN-counter; OR-set; sequence CRDTs; operational transformation vs CRDT; local-first software');
t('partitioning', 'Partitioning and consistent hashing', '3', S, 'replication; hashing', 'sharding; range vs hash partitioning; consistent hashing; virtual nodes; rebalancing; hot spots');
t('dht', 'Distributed hash tables and P2P', '4', S, 'partitioning', 'Chord; Kademlia; XOR distance; BitTorrent; IPFS');
group = 'dist-cloud';
t('cloud', 'Cloud computing', '3', G, 'containers', 'IaaS, PaaS, SaaS; serverless; autoscaling; regions and availability zones; object storage');
t('orchestration', 'Kubernetes and orchestration', '4', G, 'cloud', 'pods; scheduling; service discovery; rolling updates; service mesh');
t('event-driven-systems', 'Queues, logs and microservices', '4', S, 'rpc; replication', 'message queues; Kafka as a log; event sourcing; CQRS; sagas; backpressure; exactly-once myths');

/* --------------------------------------------------- software engineering */
area = 'software';
group = 'cs-software';
t('sw-process', 'Development process', '1', L, '', 'Waterfall; Agile; Scrum; Kanban; requirements', 'K');
t('sw-design', 'Software design and patterns', '2', G, 'oop', 'UML; design patterns; MVC; coupling and cohesion', 'K');
t('version-control', 'Version control and delivery', '1', S, '', 'Git; branching; CI/CD; semantic versioning; code review', 'K');
t('sw-architecture', 'Software architecture', '3', G, 'sw-design', 'layered; hexagonal and clean architecture; event-driven; monolith vs microservices; C4 diagrams');
t('api-design', 'API design', '3', G, 'sw-architecture; web-apis', 'resource design; versioning; pagination; idempotent endpoints; backwards compatibility; contracts');
t('testing-advanced', 'Testing in depth', '3', G, 'testing', 'test pyramid; mocks and fakes; property-based testing; mutation testing; coverage criteria (MC/DC)');
t('fuzzing', 'Fuzzing', '4', S, 'testing-advanced', 'random and mutation fuzzing; coverage-guided fuzzing (AFL, libFuzzer); sanitizers; crash triage');
t('static-analysis', 'Static analysis', '4', G, 'testing-advanced; dataflow', 'linters; type checkers as analysis; data-flow analysis; abstract interpretation; false positives');
t('refactoring', 'Refactoring and technical debt', '3', L, 'sw-design', 'code smells; refactoring catalogue; technical debt; working with legacy code');
t('build-systems', 'Build systems and dependencies', '3', S, 'version-control', 'compilation units; dependency graphs; incremental builds; Make, Bazel; package managers; version resolution');
t('observability', 'Observability and reliability', '4', G, 'sw-architecture', 'logs, metrics, traces; SLIs and SLOs; error budgets; incident response; chaos engineering');
t('hoare-logic', 'Hoare logic and invariants', '4', G, 'proofs; logic-prop', 'pre- and postconditions; loop invariants; Hoare triples; weakest preconditions; design by contract');
t('model-checking', 'Model checking', '4', S, 'hoare-logic; finite-automata', 'state spaces; temporal logic (LTL, CTL); SPIN; TLA+; state explosion; counterexamples');
t('symbolic-execution', 'Symbolic execution and SMT solvers', '4', S, 'hoare-logic; np-complete', 'symbolic execution; path conditions; SAT and SMT solvers (Z3); concolic testing (KLEE)');
t('proof-assistants', 'Proof assistants and verified software', '5', G, 'hoare-logic; type-systems', 'Coq, Lean, Isabelle; dependent types; propositions as types; CompCert; seL4');

/* --------------------------------------------- languages and compilers */
area = 'compilers';
group = 'lang-front';
t('compiler-overview', 'Compilers vs interpreters', '3', S, 'imperative', 'phases of a compiler; front end, middle, back end; interpreters; transpilers; bootstrapping');
t('lexing', 'Lexical analysis', '3', S, 'compiler-overview; finite-automata', 'tokens; regex to NFA to DFA; maximal munch; lexer generators');
t('parsing-ll', 'Top-down parsing', '3', S, 'lexing; context-free', 'grammars; recursive descent; LL(1); FIRST and FOLLOW sets; left recursion; Pratt parsing of expressions');
t('parsing-lr', 'Bottom-up parsing', '3', S, 'parsing-ll', 'shift-reduce; LR(0); SLR; LALR; LR(1); conflicts; yacc and bison; parser combinators');
t('ast-semantic', 'ASTs, scopes and type checking', '3', G, 'parsing-ll', 'abstract syntax trees; symbol tables; name resolution; scoping; type checking');
group = 'lang-theory';
t('lambda-calculus', 'Lambda calculus', '3', S, 'fp-basics', 'abstraction and application; beta reduction; free and bound variables; Church numerals; Y combinator');
t('type-systems', 'Type systems and type inference', '4', G, 'lambda-calculus; ast-semantic', 'simply typed lambda calculus; soundness (progress and preservation); subtyping; variance; parametric polymorphism; Hindley-Milner; unification');
t('semantics', 'Formal semantics', '4', G, 'lambda-calculus', 'small-step and big-step operational semantics; denotational semantics; axiomatic semantics');
t('logic-programming', 'Logic programming', '3', S, 'logic-prop', 'Prolog; unification; backtracking search; Datalog');
t('ownership', 'Ownership and borrowing', '3', G, 'type-systems; memory-model', 'RAII; ownership; borrowing; lifetimes; affine types; Rust’s borrow checker');
t('metaprogramming', 'Macros and metaprogramming', '4', L, 'ast-semantic', 'macros; hygiene; templates; reflection; DSLs');
group = 'lang-middle';
t('ir-ssa', 'Intermediate representations and SSA', '3', S, 'ast-semantic', 'three-address code; basic blocks; control-flow graph (CFG); SSA form; φ functions; LLVM IR');
t('dataflow', 'Data-flow analysis', '3', S, 'ir-ssa', 'liveness; reaching definitions; available expressions; lattices; fixed-point iteration');
t('optimizations', 'Compiler optimisations', '3', S, 'dataflow', 'constant folding and propagation; dead-code elimination; CSE; inlining; loop-invariant code motion; unrolling; vectorisation');
t('register-allocation', 'Register allocation', '3', S, 'dataflow; graph-theory', 'live ranges; interference graph; graph colouring; linear scan; spilling');
t('codegen', 'Code generation and linking', '3', G, 'register-allocation; assembly', 'instruction selection; instruction scheduling; object files (ELF); linking; loading; relocation');
group = 'lang-runtime';
t('interpreters', 'Interpreters and bytecode VMs', '3', S, 'ast-semantic', 'tree-walking interpreters; bytecode; stack vs register VMs; dispatch loops; JVM; CLR');
t('jit', 'Just-in-time compilation', '4', S, 'interpreters; optimizations', 'method vs tracing JIT; tiered compilation; inline caches; hidden classes (V8); deoptimisation');
t('garbage-collection', 'Garbage collection', '3', S, 'memory-model; graph-traversal', 'reference counting; cycles; mark-and-sweep; copying; generational GC; tri-colour marking; concurrent GC; pauses');
t('wasm', 'WebAssembly', '4', G, 'interpreters; codegen', 'stack machine; modules; linear memory; sandboxing; WASI');

/* ------------------------------------------------ security and crypto */
area = 'security';
group = 'sec-crypto';
t('sec-principles', 'Security principles and threat models', '2', L, '', 'CIA triad; threat modelling (STRIDE); attack surface; least privilege; defence in depth; Kerckhoffs’s principle');
t('classical-crypto', 'Classical ciphers and the one-time pad', '3', S, 'sec-principles; modular-arithmetic', 'Caesar; Vigenère; frequency analysis; one-time pad; perfect secrecy');
t('symmetric-crypto', 'Block ciphers and AES', '3', S, 'classical-crypto; rings-fields', 'confusion and diffusion; Feistel networks (DES); AES rounds (SubBytes, ShiftRows, MixColumns, AddRoundKey); stream ciphers (ChaCha20)');
t('cipher-modes', 'Modes of operation', '3', S, 'symmetric-crypto', 'ECB (the penguin); CBC; CTR; GCM; IVs and nonces; nonce reuse; padding oracles');
t('hash-functions', 'Cryptographic hash functions', '3', S, 'classical-crypto; probability', 'preimage and collision resistance; birthday attack; Merkle-Damgård; SHA-2; SHA-3 sponge; length extension');
t('macs-ae', 'MACs and authenticated encryption', '3', G, 'hash-functions; cipher-modes', 'MAC; HMAC; encrypt-then-MAC; AEAD; Poly1305');
t('password-storage', 'Password storage', '3', S, 'hash-functions', 'salts; rainbow tables; key stretching; bcrypt; scrypt; Argon2; credential stuffing');
t('key-exchange', 'Diffie-Hellman key exchange', '3', S, 'discrete-log', 'shared secret over a public channel; colour-mixing analogy; man-in-the-middle; ephemeral keys');
t('rsa', 'RSA', '3', S, 'fermat-euler; crt', 'key generation; encryption and decryption; signatures; padding (OAEP, PSS); why factoring matters');
t('ecc', 'Elliptic-curve cryptography', '4', S, 'elliptic-curves-math; key-exchange', 'ECDH; ECDSA; Ed25519; Curve25519; smaller keys for the same security');
t('pki', 'Signatures, certificates and PKI', '3', G, 'rsa', 'digital signatures; X.509 certificates; certificate authorities; chains of trust; revocation; certificate transparency');
t('tls', 'TLS and HTTPS', '3', S, 'pki; key-exchange; macs-ae; tcp-basics', 'TLS 1.3 handshake; cipher suites; forward secrecy; SNI; HTTPS; certificate pinning');
t('zkp', 'Zero-knowledge proofs', '5', S, 'hash-functions; interactive-proofs', 'commitments; Ali Baba cave; Schnorr protocol; zk-SNARKs; zk-STARKs');
t('mpc-he', 'Secure computation and homomorphic encryption', '5', G, 'rsa; rings-fields', 'secret sharing (Shamir); secure multi-party computation; garbled circuits; homomorphic encryption');
t('post-quantum', 'Post-quantum cryptography', '5', G, 'rsa; linear-algebra; quantum-computing', 'Shor’s algorithm threat; lattices; learning with errors (LWE); Kyber (ML-KEM); Dilithium; hash-based signatures');
t('differential-privacy', 'Differential privacy', '4', S, 'probability', 'ε-differential privacy; Laplace mechanism; privacy budget; randomised response; DP-SGD');
group = 'sec-systems';
t('authn-authz', 'Authentication and authorisation', '3', G, 'sec-principles; http', 'passwords and MFA; sessions; OAuth 2.0; OpenID Connect; JWT; ACL, RBAC, ABAC');
t('memory-attacks', 'Memory-corruption attacks', '3', S, 'assembly; memory-model', 'buffer overflows; stack smashing; shellcode; return-oriented programming (ROP); use-after-free; format strings');
t('exploit-mitigations', 'Exploit mitigations', '3', S, 'memory-attacks', 'stack canaries; DEP/NX; ASLR; control-flow integrity (CFI); sandboxing; memory-safe languages');
t('web-security', 'Web security', '3', S, 'http; sql-advanced', 'OWASP Top 10; SQL injection; XSS; CSRF; same-origin policy; CORS; CSP');
t('side-channels', 'Side channels: Spectre, Meltdown, Rowhammer', '4', S, 'speculation; cache-design; dram', 'timing attacks; cache attacks (Flush+Reload, Prime+Probe); Spectre; Meltdown; Rowhammer');
t('network-security', 'Network security', '3', G, 'tls; ipv4', 'firewalls; VPNs; IPsec; WireGuard; IDS/IPS; DDoS; zero trust');
t('malware', 'Malware and reverse engineering', '4', G, 'memory-attacks', 'viruses; worms; ransomware; rootkits; disassemblers; reverse engineering basics');

/* ------------------------------------------------ graphics and simulation */
area = 'graphics';
group = 'gfx-raster';
t('graphics-pipeline', 'The rendering pipeline', '3', S, 'linear-algebra', 'vertices; primitives; fragments; pixels; immediate vs retained mode');
t('transforms', 'Transformations and cameras', '3', S, 'linear-algebra', 'model, view and projection matrices; homogeneous coordinates; perspective divide; viewport; quaternions; gimbal lock');
t('rasterization', 'Rasterisation', '3', S, 'graphics-pipeline; transforms', 'Bresenham’s line algorithm; edge functions; barycentric coordinates; attribute interpolation; perspective-correct interpolation');
t('z-buffer', 'Visibility and the depth buffer', '3', S, 'rasterization', 'painter’s algorithm; z-buffer; z-fighting; depth precision; reversed Z');
t('texturing', 'Textures and filtering', '3', S, 'rasterization', 'UV mapping; nearest vs bilinear; mipmaps; trilinear and anisotropic filtering');
t('antialiasing', 'Anti-aliasing', '3', S, 'texturing', 'aliasing and Nyquist; SSAA; MSAA; FXAA; TAA; upscalers (DLSS, FSR)');
t('color-science', 'Colour spaces and gamma', '3', S, '', 'RGB; sRGB and linear light; gamma; HDR; tone mapping; perceptual colour spaces (OKLab)');
group = 'gfx-shading';
t('shaders', 'Shaders and GPU APIs', '3', S, 'graphics-pipeline; gpu-parallelism', 'vertex, fragment and compute shaders; GLSL, HLSL, WGSL; uniforms and buffers; OpenGL, Vulkan, DirectX, Metal, WebGPU');
t('lighting-classic', 'Classic lighting', '3', S, 'shaders', 'normals; Lambert diffuse; Phong and Blinn-Phong specular; Gouraud vs Phong shading');
t('pbr', 'Physically based rendering', '4', S, 'lighting-classic; monte-carlo', 'BRDF; microfacets (GGX); Fresnel; energy conservation; metalness workflow; image-based lighting');
t('shadows', 'Shadows', '4', S, 'z-buffer; lighting-classic', 'shadow mapping; shadow acne; PCF; cascaded shadow maps; shadow volumes');
t('deferred', 'Forward, deferred and clustered rendering', '4', G, 'lighting-classic', 'forward rendering; G-buffer; deferred shading; tiled and clustered lighting');
t('post-processing', 'Screen-space effects', '4', S, 'deferred; color-science', 'SSAO; screen-space reflections; bloom; depth of field; motion blur');
group = 'gfx-ray';
t('ray-intersection', 'Ray casting and intersections', '3', S, 'transforms', 'rays; ray-sphere; ray-plane; ray-triangle (Möller-Trumbore); ray-box (slab test)');
t('bvh', 'Bounding volume hierarchies', '4', S, 'ray-intersection; trees', 'bounding boxes; BVH construction; surface area heuristic (SAH); traversal; refitting');
t('path-tracing', 'Path tracing', '4', S, 'bvh; pbr; monte-carlo', 'rendering equation; path tracing; importance sampling; next event estimation; Russian roulette');
t('realtime-rt', 'Real-time ray tracing', '5', G, 'path-tracing; gpu-hardware-graphics', 'RT cores; hybrid rendering; denoising; ReSTIR');
t('neural-rendering', 'Neural rendering', '5', S, 'path-tracing', 'NeRF; 3D Gaussian splatting; differentiable rendering');
group = 'gfx-geometry';
t('meshes', 'Meshes and level of detail', '4', S, 'graph-theory', 'indexed meshes; half-edge structure; normals; mesh simplification (quadric error metrics); LOD', '', ['cluster-lod']);
t('curves-surfaces', 'Curves and surfaces', '4', S, 'linear-algebra', 'Bézier curves; de Casteljau; B-splines; NURBS; subdivision surfaces (Catmull-Clark)');
t('implicit-surfaces', 'Implicit surfaces and SDFs', '4', S, 'meshes; ray-intersection', 'signed distance fields; ray marching; CSG; marching squares and marching cubes');
t('procedural', 'Procedural generation', '4', S, 'texturing', 'value and Perlin noise; simplex noise; fractal noise; L-systems; wave function collapse');
group = 'gfx-animation';
t('game-loop', 'The game loop', '3', S, 'imperative', 'fixed vs variable time step; interpolation; frame pacing; entity-component-system (ECS)');
t('animation', 'Keyframes and skeletal animation', '4', S, 'transforms; curves-surfaces', 'keyframes; interpolation and easing; slerp; skeletons; skinning; blend shapes');
t('ik', 'Inverse kinematics', '4', S, 'animation; newton-optimization', 'forward vs inverse kinematics; CCD IK; FABRIK; Jacobian methods');
t('rigid-body', 'Rigid-body dynamics', '4', S, 'ode-solvers', 'linear and angular motion; inertia tensors; impulses; contact resolution; constraints; sleeping');
t('collision-detection', 'Collision detection', '4', S, 'rigid-body; bvh', 'broad phase (sweep and prune, spatial hashing, BVH); narrow phase (SAT, GJK, EPA); continuous collision detection', '', ['ccd']);
t('soft-body', 'Cloth and soft bodies', '4', S, 'rigid-body', 'mass-spring systems; position-based dynamics (PBD); XPBD; constraint solving');
t('fluids', 'Fluid simulation', '5', S, 'soft-body; pde-relaxation', 'smoothed-particle hydrodynamics (SPH); Eulerian grids; Stam’s stable fluids; FLIP and PIC');

/* -------------------------------------------------- HCI and visualisation */
area = 'hci';
group = 'cs-hci';
t('hci-laws', 'Fitts’s law and Hick’s law', '2', S, '', 'Fitts’s law; Hick’s law; reaction time; GOMS and keystroke-level models');
t('usability', 'Usability and interaction design', '2', G, '', 'Nielsen’s heuristics; affordances; mental models; Norman’s gulfs of execution and evaluation');
t('user-research', 'User research and experiments', '3', G, 'usability; probability', 'interviews; think-aloud; usability tests; SUS questionnaire; A/B tests');
t('accessibility', 'Accessibility', '3', S, 'usability; color-science', 'WCAG; contrast ratios; screen readers; ARIA; colour-blindness simulation');
t('perception-vis', 'Perception for visualisation', '3', S, 'color-science', 'pre-attentive features; Gestalt principles; visual encodings; colour maps (viridis)');
t('vis-techniques', 'Visualisation techniques', '4', S, 'perception-vis', 'force-directed graph layout; treemaps; parallel coordinates; small multiples');
t('vr-ar', 'VR and AR', '4', G, 'transforms', 'stereoscopy; head tracking; latency and motion sickness; foveated rendering');
t('ui-architecture', 'UI architecture', '3', G, 'sw-design', 'UI event loops; MVC and MVVM; reactive UIs; virtual DOM; signals');

/* ------------------------------------------------------------------- AI */
area = 'ai';
group = 'ai-agents';
t('ai-search', 'Search and games', '2', S, 'graph-traversal', 'A*; minimax; alpha-beta; MCTS', 'K');
t('rl-theory', 'Reinforcement learning', '4', S, 'probability', 'MDP; value iteration; Q-learning; policy gradients', 'K');
group = 'ai-learning';
t('ml-fundamentals', 'Machine learning', '3', S, 'probability; linear-algebra; calculus', 'supervised learning; backpropagation; SGD; regularisation', 'K');
group = 'ai-architectures';
t('deep-learning', 'Deep learning architectures', '3', S, 'ml-fundamentals', 'CNN; RNN; transformers', 'K');
t('ml-systems', 'ML systems', '5', G, 'deep-learning; gpu-parallelism', 'MLOps; serving; quantisation; data, tensor and pipeline parallelism', 'K');

/* -------------------------------------------------------------- society */
area = 'society';
group = 'cs-society';
t('law-ethics', 'Law and ethics', '1', L, '', 'GDPR; EU AI Act; intellectual property; codes of conduct', 'S');
t('open-source', 'Open-source licences', '2', L, '', 'MIT; Apache; GPL; copyleft', 'S');
t('sustainability', 'Sustainable computing', '3', L, '', 'energy use; green software; e-waste', 'S');

export const CURRICULUM: CurriculumTopic[] = T;
